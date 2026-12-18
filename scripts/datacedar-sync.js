"use strict";

// DataCedar is a historical research source, not a live/consolidated EGX feed.
// Resolve tickers against DataCedar's own EGX symbol directory before requesting
// bars. A ticker appearing in an external EGX/Sharia list is not proof that the
// DataCedar API uses that exact symbol id.
const fs = require("node:fs");

const inputPath = process.argv[2] || "/tmp/hist.json";
const outputPath = process.argv[3] || "/tmp/datacedar-history.json";
const key = process.env.DATACEDAR_API_KEY || "";
const BASE = "https://api.datacedar.com/v3";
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
  if (!d || ![o, h, l, c].every(Number.isFinite) || [o, h, l, c].some(x => x <= 0)) return null;
  if (h < Math.max(o, c, l) || l > Math.min(o, c, h)) return null;
  return { d, o, h, l, c, v: Number.isFinite(v) && v >= 0 ? v : 0, src: "datacedar" };
};

async function apiGet(url) {
  const response = await fetch(url, {
    headers: { "X-API-Key": key, "Accept": "application/json" },
    signal: AbortSignal.timeout(25000)
  });
  if (!response.ok) {
    const body = (await response.text()).slice(0, 300);
    const error = new Error("HTTP " + response.status + " " + body);
    error.status = response.status;
    error.retryAfterSeconds = Number(response.headers.get("retry-after")) || 0;
    throw error;
  }
  return response.json();
}

async function getEgxSymbolDirectory() {
  // One directory request replaces hundreds of speculative ticker requests.
  const json = await apiGet(BASE + "/exchanges/egx/symbols?limit=1000");
  if (!json || !Array.isArray(json.data)) {
    throw new Error("Unexpected EGX symbol-directory schema: expected data[]; refusing unverified ticker requests.");
  }
  const byTicker = new Map();
  for (const row of json.data) {
    const sid = String(row && (row.sid || row.id || row.symbol_id) || "").trim();
    // Prefer the exchange-qualified sid: some directory payloads use "symbol"
    // for a display name rather than the exchange ticker.
    const rawTicker = sid.includes(":")
      ? sid.split(":").pop()
      : (row && (row.ticker || row.symbol || row.code)) || "";
    const ticker = cleanTicker(rawTicker).replace(/\\.CA$/, "").replace(/^.*:/, "");
    if (!ticker) continue;
    const canonicalSid = sid.includes(":") ? sid : "egx:" + ticker;
    byTicker.set(ticker, canonicalSid);
  }
  if (!byTicker.size) throw new Error("DataCedar EGX symbol directory returned no usable symbols.");
  return byTicker;
}

async function requestBars(sid) {
  const url = BASE + "/stocks/" + encodeURIComponent(sid) +
    "/bars?timeframe=1Day&adjustment=raw&order=asc&limit=50000";
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const json = await apiGet(url);
      if (!json || !Array.isArray(json.data)) throw new Error("Unexpected bars response schema: data[] missing");
      return json.data.map(validBar).filter(Boolean);
    } catch (error) {
      if (error.status !== 429 && error.status !== 503) throw error;
      const retry = Number(error.retryAfterSeconds);
      await sleep(Math.max(1100, Number.isFinite(retry) && retry > 0 ? retry * 1000 : (attempt + 1) * 3000));
    }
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
  if (!universe || !universe.stocks || typeof universe.stocks !== "object") {
    throw new Error("Invalid source history schema: stocks{} missing");
  }

  let hist = { schemaVersion: 1, source: "datacedar", dataType: "daily_historical_raw", stocks: {} };
  if (fs.existsSync(outputPath)) {
    const prior = JSON.parse(fs.readFileSync(outputPath, "utf8"));
    if (prior && prior.stocks && typeof prior.stocks === "object") hist = prior;
  }

  const symbolSet = new Set(Object.keys(universe.stocks).map(cleanTicker).filter(x => /^[A-Z0-9]{2,12}$/.test(x)));
  // The EGX official feed is the canonical ticker ↔ ISIN crosswalk.
  // DataCedar's EGX directory mostly identifies securities by ISIN, not Reuters ticker.
  const isinByTicker = new Map();
  try {
    const egx = JSON.parse(fs.readFileSync("public/data/egx-listed-stocks.json", "utf8"));
    for (const row of (Array.isArray(egx.stocks) ? egx.stocks : [])) {
      const ticker = cleanTicker(row && row.ticker);
      const isin = cleanTicker(row && row.isin);
      if (ticker && isin) isinByTicker.set(ticker, isin);
    }
  } catch {
    console.log("DataCedar: official EGX ticker/ISIN crosswalk unavailable.");
  }
  for (const [file, field] of [
    ["public/data/boubyan-sharia-universe.json", "entries"],
    ["public/data/egx33-constituents.json", "constituents"]
  ]) {
    try {
      const reference = JSON.parse(fs.readFileSync(file, "utf8"));
      const rows = Array.isArray(reference[field]) ? reference[field] : [];
      for (const row of rows) {
        if (file.includes("boubyan") &&
            !(row && row.operatesAccordingToShariahProvisions === true &&
              row.egxListingStatus === "matched_current_egx_stock_info_feed")) continue;
        const ticker = cleanTicker(row && row.ticker);
        if (/^[A-Z0-9]{2,12}$/.test(ticker)) {
          symbolSet.add(ticker);
          const isin = cleanTicker(row && (row.egxIsin || row.isin));
          if (isin && !isinByTicker.has(ticker)) isinByTicker.set(ticker, isin);
        }
      }
    } catch {
      console.log("DataCedar: optional universe file unavailable: " + file);
    }
  }

  const symbols = [...symbolSet].sort();
  const report = {
    source: "datacedar",
    mode: "daily_historical_raw_separate_dataset",
    startedAt: new Date().toISOString(),
    directorySymbols: 0,
    directorySample: [],
    universeSymbols: symbols.length,
    isinMappedSymbols: 0,
    universeSample: symbols.slice(0, 25),
    requested: 0,
    matched: 0,
    matchedSample: [],
    notListed: 0,
    updated: 0,
    noData: 0,
    failed: 0,
    barsMerged: 0,
    errors: []
  };

  console.log("DataCedar: loading the official EGX symbol directory before any bars calls.");
  let directory;
  try {
    directory = await getEgxSymbolDirectory();
    report.directorySymbols = directory.size;
    report.directorySample = [...directory.entries()].slice(0, 40).map(([ticker, sid]) => ({ ticker, sid }));
    report.isinMappedSymbols = symbols.filter(ticker => isinByTicker.has(ticker)).length;
  } catch (error) {
    report.failed = 1;
    report.errors.push({ stage: "symbol_directory", status: error.status || null, error: String(error.message || error).slice(0, 300) });
    report.finishedAt = new Date().toISOString();
    fs.writeFileSync("/tmp/datacedar-report.json", JSON.stringify(report, null, 2));
    console.error("DataCedar directory resolution failed; no speculative ticker requests were sent.");
    process.exitCode = 1;
    return;
  }

  const matched = [];
  for (const ticker of symbols) {
    const isin = isinByTicker.get(ticker);
    const sid = directory.get(ticker) || (isin ? directory.get(isin) : null);
    if (sid) matched.push({ ticker, sid, matchedBy: directory.has(ticker) ? "ticker" : "official_egx_isin" });
    else {
      report.notListed++;
      console.log("DataCedar " + ticker + ": not present in DataCedar EGX symbol directory; skipped without a bars request.");
    }
  }
  report.matched = matched.length;
  report.matchedSample = matched.slice(0, 20).map(x => ({ ticker: x.ticker, sid: x.sid, matchedBy: x.matchedBy }));
  console.log("DataCedar directory: " + report.directorySymbols + " symbols; matched " +
    report.matched + "/" + report.universeSymbols + " requested tickers. Fetching daily bars only for exact directory matches.");

  // Keep the first bars call outside the directory request's one-second window.
  if (matched.length) await sleep(1100);

  for (let i = 0; i < matched.length; i++) {
    const { ticker, sid } = matched[i];
    report.requested++;
    try {
      const incoming = await requestBars(sid);
      if (!incoming.length) {
        report.noData++;
        console.log("DataCedar " + ticker + " (" + sid + "): no daily bars in Explorer window.");
      } else {
        const byDate = new Map();
        const existing = Array.isArray(hist.stocks[ticker]) ? hist.stocks[ticker] : [];
        for (const bar of existing) if (bar && bar.d) byDate.set(String(bar.d).slice(0, 10), bar);
        for (const bar of incoming) {
          const prior = byDate.get(bar.d);
          byDate.set(bar.d, prior && prior.src !== "datacedar" ? { ...prior, ...bar } : bar);
        }
        const merged = [...byDate.values()]
          .sort((a, b) => String(a.d).localeCompare(String(b.d)))
          .slice(-520);
        hist.stocks[ticker] = merged;
        report.updated++;
        report.barsMerged += incoming.length;
        console.log("DataCedar " + ticker + ": " + incoming.length + " daily bars; merged history " + merged.length + ".");
      }
    } catch (error) {
      report.failed++;
      report.errors.push({ ticker, sid, status: error.status || null, error: String(error.message || error).slice(0, 300) });
      console.log("DataCedar " + ticker + " (" + sid + "): skipped — " + String(error.message || error).slice(0, 200));
      if (error.status === 401 || error.status === 403) {
        console.log("DataCedar credentials/plan rejected; stopping requests to avoid wasting calls.");
        break;
      }
    }
    // Explorer admits one request per second. The directory call also counts,
    // and this delay is intentionally conservative.
    await sleep(1100);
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
    updatedSymbols: report.updated,
    directorySymbols: report.directorySymbols,
    matchedUniverseSymbols: report.matched
  };
  fs.writeFileSync(outputPath, JSON.stringify(hist));
  fs.writeFileSync("/tmp/datacedar-report.json", JSON.stringify(report, null, 2));
  console.log("DataCedar summary: " + JSON.stringify({
    directorySymbols: report.directorySymbols,
    universeSymbols: report.universeSymbols,
    matched: report.matched,
    notListed: report.notListed,
    requested: report.requested,
    updated: report.updated,
    noData: report.noData,
    failed: report.failed,
    barsMerged: report.barsMerged
  }));
}

main().catch(error => {
  console.error("DataCedar sync failed:", error);
  process.exitCode = 1;
});
