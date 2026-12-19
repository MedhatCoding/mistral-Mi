"use strict";
const fs = require("node:fs");
const { buildIntradaySignals } = require("./intraday-signals");

function read(path, fallback) {
  try { return JSON.parse(fs.readFileSync(path, "utf8")); }
  catch (_) { return fallback; }
}

const boubyan = read("public/data/boubyan-sharia-universe.json", { entries: [] });
const egx33 = read("public/data/egx33-constituents.json", { constituents: [] });
const records = [...(boubyan.entries || []).filter(x => x.operatesAccordingToShariahProvisions === true && x.egxListingStatus === "matched_current_egx_stock_info_feed"), ...(egx33.constituents || [])];
const names = {};
const symbols = [...new Set(records.map(x => {
  const ticker = String(x.ticker || "").trim().toUpperCase();
  if (ticker) names[ticker] = x.companyName || x.boubyanCompanyName || x.egxCompanyName || ticker;
  return ticker;
}).filter(Boolean))];

const snapshot = read("intraday-bars.json", { enabled: false, reason: "intraday_bars_missing", bars: {} });
const result = buildIntradaySignals(snapshot, symbols, Date.now(), {
  maxBarAgeMinutes: 5,
  minPriorSessions: 3,
  minRelativeVolume: 1.5,
  minMomentumPct: 0.5,
  minTurnoverEgp: 5000000
});
const output = {
  t: result.enabled === true ? Date.now() : 0,
  src: result.source || "datacedar_1m",
  eligible: result.enabled === true,
  reason: result.reason || (result.enabled && !(result.list || []).length ? "لا توجد فرصة تستوفي شروط الاختراق والحجم النسبي الآن." : null),
  dataType: result.dataType || "historical_one_minute_bars_not_realtime_feed",
  maxObservedBarAgeMinutes: result.maxObservedBarAgeMinutes ?? null,
  list: (result.list || []).map(x => ({
    s: x.ticker, n: names[x.ticker] || x.ticker, p: x.price,
    mom: x.momentumPct, vmul: x.relativeVolume, stop: x.stop, target: x.target,
    d: new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()),
    quoteTimestamp: x.quoteTimestamp, barAgeMinutes: x.barAgeMinutes,
    vwap: x.vwap, openingRangeHigh: x.openingRangeHigh, currentTurnoverEgp: x.currentTurnoverEgp
  }))
};
fs.writeFileSync("intraday.json", JSON.stringify(output));
console.log("Intraday picks: enabled=" + output.eligible + ", candidates=" + output.list.length + ", maxBarAge=" + output.maxObservedBarAgeMinutes);
