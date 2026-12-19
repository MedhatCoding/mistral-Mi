"use strict";
const fs = require("node:fs");
const { gzipSync } = require("node:zlib");
function isEgyptPostSession(now = Date.now()) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(now));
  const get = k => parts.find(p => p.type === k)?.value;
  const day = get("weekday");
  const minute = Number(get("hour")) * 60 + Number(get("minute"));
  return ["Sun", "Mon", "Tue", "Wed", "Thu"].includes(day) && minute >= 14 * 60 + 35 && minute < 18 * 60;
}

const BASE = "https://api.datacedar.com/v3";
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const now = Date.now();
const from = new Date(now - 7 * 86400000).toISOString();
const to = new Date(now).toISOString();

function read(path) { return JSON.parse(fs.readFileSync(path, "utf8")); }
function writeSnapshot(value) { fs.writeFileSync("intraday-bars.json.gz", gzipSync(Buffer.from(JSON.stringify(value)))); }
function universe() {
  const b = read("public/data/boubyan-sharia-universe.json");
  const e = read("public/data/egx33-constituents.json");
  return [...new Set([...(b.entries || []).filter(x => x.operatesAccordingToShariahProvisions === true && x.egxListingStatus === "matched_current_egx_stock_info_feed"), ...(e.constituents || [])]
    .map(x => String(x.ticker || "").trim().toUpperCase()).filter(Boolean))].sort();
}
function rowsFor(data, ticker) {
  if (!data || typeof data !== "object") return [];
  const key = Object.keys(data).find(k => String(k).toUpperCase().endsWith(":" + ticker));
  return key && Array.isArray(data[key]) ? data[key] : [];
}
async function requestBatch(tickers, key) {
  const url = new URL(BASE + "/stocks/bars");
  url.searchParams.set("symbols", tickers.map(t => "egx:" + t).join(","));
  url.searchParams.set("timeframe", "1m");
  url.searchParams.set("from", from);
  url.searchParams.set("to", to);
  url.searchParams.set("order", "asc");
  url.searchParams.set("limit", "5000");
  for (let attempt = 0; attempt < 4; attempt++) {
    const response = await fetch(url, {
      headers: { Authorization: "Bearer " + key, Accept: "application/json" },
      signal: AbortSignal.timeout(30000)
    });
    if (response.status === 429) {
      const retry = Math.max(1, Math.min(60, Number(response.headers.get("Retry-After")) || 2));
      await sleep(retry * 1000);
      continue;
    }
    if (!response.ok) throw new Error("DataCedar HTTP " + response.status + ": " + (await response.text()).slice(0, 300));
    const json = await response.json();
    return {
      json,
      rateLimit: {
        limit: response.headers.get("X-RateLimit-Limit"),
        remaining: response.headers.get("X-RateLimit-Remaining"),
        reset: response.headers.get("X-RateLimit-Reset"),
        retryAfter: response.headers.get("Retry-After")
      }
    };
  }
  throw new Error("DataCedar rate limit retries exhausted");
}

async function main() {
  const key = process.env.DATACEDAR_API_KEY;
  if (!isEgyptPostSession(now)) {
    console.log("DataCedar skipped: runs once after the EGX close on business days; previous snapshot preserved");
    return;
  }
  if (!key) {
    writeSnapshot({
      schemaVersion: 1, enabled: false, source: "datacedar",
      reason: "DATACEDAR_API_KEY is not configured", bars: {}
    });
    console.log("DataCedar disabled: missing DATACEDAR_API_KEY");
    return;
  }
  const symbols = universe();
  const output = {};
  const errors = [];
  let lastRateLimit = null;
  for (let i = 0; i < symbols.length; i += 3) {
    const batch = symbols.slice(i, i + 3);
    try {
      const response = await requestBatch(batch, key);
      const json = response.json;
      lastRateLimit = response.rateLimit;
      for (const ticker of batch) {
        const bars = rowsFor(json.data, ticker).map(b => ({
          ts: Number(b.ts_ms), open: Number(b.open), high: Number(b.high),
          low: Number(b.low), close: Number(b.close), volume: Number(b.volume || 0),
          vwap: b.vwap == null ? null : Number(b.vwap), tradeCount: Number(b.trade_count || 0)
        })).filter(b => Number.isFinite(b.ts) && b.ts > 0 && b.close > 0).sort((a,b) => a.ts - b.ts);
        output[ticker] = bars;
      }
      if (lastRateLimit && lastRateLimit.remaining != null && Number(lastRateLimit.remaining) <= 0) {
        errors.push({ batch: [], message: "Provider quota exhausted; remaining symbols skipped." });
        for (const ticker of symbols.slice(i + 3)) output[ticker] = [];
        break;
      }
    } catch (error) {
      errors.push({ batch, message: String(error && error.message || error) });
      for (const ticker of batch) output[ticker] = [];
    }
    if (i + 3 < symbols.length) await sleep(1100);
  }
  const covered = Object.values(output).filter(x => x.length).length;
  writeSnapshot({
    schemaVersion: 1, enabled: true, isRealtime: false, source: "datacedar",
    dataType: "historical_one_minute_bars_not_realtime_feed",
    retrievedAt: new Date().toISOString(), from, to, requestedSymbols: symbols.length,
    coveredSymbols: covered, errors, rateLimit: lastRateLimit, requestsMade: Math.ceil(symbols.length / 3), bars: output
  });
  console.log("DataCedar 1m bars: " + covered + "/" + symbols.length + " symbols; requests=" + Math.ceil(symbols.length / 3) + "; errors=" + errors.length + "; remaining=" + (lastRateLimit?.remaining ?? "not reported"));
}

main().catch(error => {
  writeSnapshot({
    schemaVersion: 1, enabled: false, source: "datacedar",
    reason: String(error && error.message || error), bars: {}
  });
  console.error(error);
  process.exitCode = 1;
});
