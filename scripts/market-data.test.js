"use strict";
const assert = require("node:assert/strict");
const { PROVIDERS, normalizeQuote, validateQuote, parseTimestamp, buildLiveSnapshot, isEgyptSession } = require("./market-data");
PROVIDERS.testlive = { label: "Synthetic test feed", mode: "realtime", maxQuoteAgeMinutes: 30, realTime: true };

const now = Date.parse("2026-12-10T10:30:00+02:00");
const fresh = normalizeQuote({
  ticker: "COMI", price: 125, trade_date: "2026-12-10",
  quote_timestamp: "2026-12-10T10:15:00+02:00", volume: 1000
}, "testlive", now);
assert.equal(fresh.quoteTimestamp, "2026-12-10T08:15:00.000Z");
assert.equal(validateQuote(fresh, now).valid, true);
assert.equal(validateQuote(fresh, now).freshness, "realtime");
assert.equal(fresh.timestampKind, "trade_timestamp");
const exactStamp = normalizeQuote({ ticker: "COMI", price: 125, trade_date: "2026-12-10", quote_timestamp: "2026-12-10T10:20:00+02:00" }, "testlive", now);
assert.equal(exactStamp.timestampKind, "trade_timestamp");

const missingTime = normalizeQuote({ ticker: "COMI", price: 125, trade_date: "2026-12-10" }, "testlive", now);
assert.equal(validateQuote(missingTime, now).reason, "source_timestamp_missing");
const snapshot = normalizeQuote({ ticker: "COMI", price: 125, trade_date: "2026-12-10", updated_at: "2026-12-10T10:15:00+02:00" }, "mansa", now);
assert.equal(snapshot.timestampKind, "provider_snapshot");
assert.equal(validateQuote(snapshot, now).reason, "provider_snapshot_is_not_per_security_trade_time");
const periodic = normalizeQuote({ ticker: "COMI", price: 125, trade_date: "2026-12-10", quote_timestamp: "2026-12-10T10:15:00+02:00" }, "mansa", now);
assert.equal(validateQuote(periodic, now).reason, "provider_not_verified_realtime_feed");
const delayed = normalizeQuote({ ticker: "COMI", price: 125, trade_date: "2026-12-10", quote_timestamp: "2026-12-10T10:15:00+02:00" }, "oanor", now);
assert.equal(validateQuote(delayed, now).reason, "provider_not_verified_realtime_feed");

const stale = normalizeQuote({
  ticker: "COMI", price: 125, trade_date: "2026-12-10",
  quote_timestamp: "2026-12-10T09:00:00+02:00"
}, "testlive", now);
assert.equal(validateQuote(stale, now).reason, "quote_too_old");

const priorDay = normalizeQuote({
  ticker: "COMI", price: 125, trade_date: "2026-12-09",
  quote_timestamp: "2026-12-10T10:20:00+02:00"
}, "testlive", now);
assert.equal(validateQuote(priorDay, now).reason, "not_current_cairo_trade_date");

assert.equal(parseTimestamp(1796890500000), 1796890500000);
assert.equal(buildLiveSnapshot([{ ticker: "COMI", price: 125 }], "testlive", now).validIntradayCount, 0);
assert.equal(isEgyptSession(now), true);
assert.equal(isEgyptSession(Date.parse("2026-12-11T20:30:00+02:00")), false);
console.log("market-data tests: 16 assertions passed");
