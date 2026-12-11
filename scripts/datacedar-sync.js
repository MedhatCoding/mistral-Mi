"use strict";

// DataCedar is a historical research source, not a live/consolidated EGX feed.
// Explorer/free: 1 year daily history, 1 req/sec, 3 symbols/request plan cap.
// The documented EGX bars route is symbol-scoped, so this client deliberately
// makes one symbol request at a time and spaces requests by 1.1 seconds.

const fs = require("node:fs");

const inputPath = process.argv[2] || "/tmp/hist.json";
const outputPath = process.argv[3] || "/tmp/datacedar-history.json";
const key = process.env.DATACEDAR_API_KEY || "";
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const cleanTicker = value => String(value || "").trim().toUpperCase();
const dateFromBar = bar => {
  if (bar && bar.date) return String(bar.date).slice(0, 10);
  const raw = bar && (bar.ts_ms ?? bar.timestamp ?? bar.time);
  if (raw == null) return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  const ms = n < 1e12 ? n * 1000 : n;
  return new Date(ms).toISOString().slice(0, 10);
};
const validBar = bar => {
  const d = dateFromBar(bar);
  const o = Number(bar && bar.open), h = Number(bar && bar.high);
  const l = Number(bar && bar.low), c = Number(bar && bar.close);
  const v = Number(bar && bar.volume);
  if (!d || ![o,h,l,c].every(Number.isFinite) || [o,h,l,c].some(x => x <= 0)) return null;
  if (h < Math.max(o,c,l) || l > Math.min(o,c,h)) return null;
  return { d, o, h, l, c, v: Number.isFinite(v) && v >= 0 ? v : 0, src: "datacedar" };
};

async function requestBars(ticker) {
  const symbol = encodeURIComponent("egx:" + ticker);
  const url = "https://api.datacedar.com/v3/stocks/" + symbol +
    "/bars?timeframe=1Day&adjustment=raw&order=asc&limit=50000";
  for (let attempt = 0; attempt < 4; attempt++) {
    const response = await fetch(url, {
      headers: { "X-API-Key": key, "Accept": "application/json" },
      signal: AbortSignal.timeout(25000)
    });
    if (response.status === 429 || response.status === 503) {
      const retry = Number(response.headers.get("retry-after"));
      await sleep(Math.max(1100, Number.isFinite(retry) && retry > 0 ? retry * 1000 : (attempt + 1) * 3000));
      continue;
    }
    if (!response.ok) {
      const body = (await response.text()).slice(0, 240);
      const error = new Error("HTTP " + response.status + " " + body);
      error.status = response.status;
      throw error;
    }
    const json = await response.json();
    if (!json || !Array.isArray(json.data)) throw new Error("Unexpected response schema: data[] missing");
    return json.data.map(validBar).filter(Boolean);
  }
  throw new Error("rate_limit_retries_exhausted");
}

async function main() {
  if (!key) {
    console.log("DataCedar skipped: DATACEDAR_API_KEY is not configured; existing history unchanged.");
    return;
  }
  if (!fs.existsSync(inputPath)) throw new Error("History file not found: " + inputPath);
  const universe = JSON.parse(fs.readFileSync(inputPath, "utf8"));
  if (!universe || !universe.stocks || typeof universe.stocks !== "object") throw new Error("Invalid source history schema: stocks{} missing");
  let hist = { schemaVersion: 1, source: "datacedar", dataType: "daily_historical_raw", stocks: {} };
  if (fs.existsSync(outputPath)) {
    const prior = JSON.parse(fs.readFileSync(outputPath, "utf8"));
    if (prior && prior.stocks && typeof prior.stocks === "object") hist = prior;
  }

  const symbolSet = new Set(Object.keys(universe.stocks).map(cleanTicker).filter(x => /^[A-Z0-9]{2,12}$/.test(x)));
  for (const [file, field] of [
    ["public/data/boubyan-sharia-universe.json", "entries"],
    ["public/data/egx33-constituents.json", "constituents"]
  ]) {
    try {
      const reference = JSON.parse(fs.readFileSync(file, "utf8"));
      for (const row of (Array.isArray(reference[field]) ? reference[field] : [])) {
        const ticker = cleanTicker(row && row.ticker);
        if (/^[A-Z0-9]{2,12}$/.test(ticker)) symbolSet.add(ticker);
      }
    } catch (error) {
      console.log("DataCedar: optional Sharia universe file unavailable: " + file);
    }
  }
  const symbols = [...symbolSet].sort();
  const report = { source: "datacedar", mode: "daily_historical_raw_separate_dataset", startedAt: new Date().toISOString(),
    requested: 0, updated: 0, noData: 0, failed: 0, barsMerged: 0, errors: [] };
  console.log("DataCedar: " + symbols.length + " EGX symbols; writing a separate raw historical dataset so it cannot silently overwrite the primary analysis history.");

  for (let i = 0; i < symbols.length; i++) {
    const ticker = symbols[i];
    report.requested++;
    try {
      const incoming = await requestBars(ticker);
      if (!incoming.length) {
        report.noData++;
        console.log("DataCedar " + ticker + ": no daily bars in Explorer window.");
      } else {
        const byDate = new Map();
        const existing = Array.isArray(hist.stocks[ticker]) ? hist.stocks[ticker] : [];
        for (const bar of existing) if (bar && bar.d) byDate.set(String(bar.d).slice(0,10), bar);
        for (const bar of incoming) {
          const prior = byDate.get(bar.d);
          byDate.set(bar.d, prior && prior.src !== "datacedar" ? { ...prior, ...bar } : bar);
        }
        const merged = [...byDate.values()].sort((a,b) => String(a.d).localeCompare(String(b.d))).slice(-520);
        hist.stocks[ticker] = merged;
        report.updated++;
        report.barsMerged += incoming.length;
        console.log("DataCedar " + ticker + ": " + incoming.length + " daily bars; merged history " + merged.length + ".");
      }
    } catch (error) {
      report.failed++;
      report.errors.push({ ticker, status: error.status || null, error: String(error.message || error).slice(0,240) });
      console.log("DataCedar " + ticker + ": skipped — " + String(error.message || error).slice(0,180));
      if (error.status === 401 || error.status === 403) {
        console.log("DataCedar credentials/plan rejected; stopping requests to avoid wasting calls.");
        break;
      }
    }
    if (i < symbols.length - 1) await sleep(1100);
  }

  report.finishedAt = new Date().toISOString();
  hist.sources = hist.sources || {};
  hist.sources.datacedar = {
    updatedAt: report.finishedAt,
    dataType: "daily_historical_raw",
    planWindow: "Explorer: up to one year, subject to symbol availability",
    isRealtime: false,
    officialExchangeFeed: false,
    adjustment: "raw",
    integratedIntoPrimaryHistory: false,
    updatedSymbols: report.updated
  };
  fs.writeFileSync(outputPath, JSON.stringify(hist));
  fs.writeFileSync("/tmp/datacedar-report.json", JSON.stringify(report, null, 2));
  console.log("DataCedar summary: " + JSON.stringify({
    requested: report.requested, updated: report.updated, noData: report.noData,
    failed: report.failed, barsMerged: report.barsMerged
  }));
}

main().catch(error => {
  console.error("DataCedar sync failed:", error);
  process.exitCode = 1;
});
