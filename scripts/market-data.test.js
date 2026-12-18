"use strict";
const assert = require("node:assert/strict");
const { normalizeQuote, validateQuote, parseTimestamp, buildLiveSnapshot, isEgyptSession } = require("./market-data");

const now = Date.parse("2026-12-10T10:30:00+02:00");
const fresh = normalizeQuote({
  ticker: "COMI", price: 125, trade_date: "2026-12-10",
  quote_timestamp: "2026-12-10T10:15:00+02:00", volume: 1000
}, "oanor", now);
assert.equal(fresh.quoteTimestamp, "2026-12-10T08:15:00.000Z");
assert.equal(validateQuote(fresh, now).valid, true);
assert.equal(validateQuote(fresh, now).freshness, "delayed");
assert.equal(fresh.timestampKind, "trade_timestamp");
const exactStamp = normalizeQuote({ ticker: "COMI", price: 125, trade_date: "2026-12-10", quote_timestamp: "2026-12-10T10:20:00+02:00" }, "oanor", now);
assert.equal(exactStamp.timestampKind, "trade_timestamp");

const missingTime = normalizeQuote({ ticker: "COMI", price: 125, trade_date: "2026-12-10" }, "mansa", now);
assert.equal(validateQuote(missingTime, now).reason, "source_timestamp_missing");
const snapshot = normalizeQuote({ ticker: "COMI", price: 125, trade_date: "2026-12-10", updated_at: "2026-12-10T10:15:00+02:00" }, "mansa", now);
assert.equal(snapshot.timestampKind, "provider_snapshot");
assert.equal(validateQuote(snapshot, now).reason, "provider_snapshot_is_not_per_security_trade_time");

const stale = normalizeQuote({
  ticker: "COMI", price: 125, trade_date: "2026-12-10",
  quote_timestamp: "2026-12-10T09:00:00+02:00"
}, "oanor", now);
assert.equal(validateQuote(stale, now).reason, "quote_too_old");

const priorDay = normalizeQuote({
  ticker: "COMI", price: 125, trade_date: "2026-12-09",
  quote_timestamp: "2026-12-10T10:20:00+02:00"
}, "mansa", now);
assert.equal(validateQuote(priorDay, now).reason, "not_current_cairo_trade_date");

assert.equal(parseTimestamp(1796890500000), 1796890500000);
assert.equal(buildLiveSnapshot([{ ticker: "COMI", price: 125 }], "mansa", now).validIntradayCount, 0);
assert.equal(isEgyptSession(now), true);
assert.equal(isEgyptSession(Date.parse("2026-12-11T20:30:00+02:00")), false);
console.log("market-data tests: 14 assertions passed");
