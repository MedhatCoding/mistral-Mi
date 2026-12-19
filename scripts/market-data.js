"use strict";

// Shared validator: retrieval time never substitutes for the provider quote timestamp.

const PROVIDERS = {
  mansa: { label: "Mansa", mode: "periodic", declaredCadenceMinutes: 30, maxQuoteAgeMinutes: 40, realTime: false },
  oanor: { label: "OANOR", mode: "delayed", declaredDelayMinutes: 15, maxQuoteAgeMinutes: 30, realTime: false },
  egxapi: { label: "EGXAPI", mode: "unverified", realTime: false }
};

function parseTimestamp(value) {
  if (value == null || value === "") return null;
  if (typeof value === "number" || /^\d+(\.\d+)?$/.test(String(value))) {
    const n = Number(value);
    if (!Number.isFinite(n)) return null;
    const ms = n < 1e12 ? n * 1000 : n;
    return Number.isFinite(ms) ? ms : null;
  }
  const ms = Date.parse(String(value));
  return Number.isFinite(ms) ? ms : null;
}

function firstDefined(obj, keys) {
  for (const key of keys) if (obj && obj[key] != null && obj[key] !== "") return obj[key];
  return null;
}

function normalizeQuote(raw, provider, retrievedAt = Date.now()) {
  if (!raw || typeof raw !== "object") return null;
  const source = String(provider || "").toLowerCase();
  const ticker = String(firstDefined(raw, ["ticker", "symbol", "canonical_symbol", "code"]) || "").trim().toUpperCase();
  const price = Number(firstDefined(raw, ["price", "last_price", "current_price", "last", "close"]));
  if (!ticker || !Number.isFinite(price) || price <= 0) return null;
  const timestampRaw = firstDefined(raw, ["quote_timestamp", "last_trade_time", "as_of", "updated_at", "timestamp", "datetime", "time"]);
  const quoteTimestamp = parseTimestamp(timestampRaw);
  const timestampKind = raw.timestamp_kind || (firstDefined(raw, ["quote_timestamp", "last_trade_time"]) != null ? "trade_timestamp" : "provider_snapshot");
  const retrieved = parseTimestamp(retrievedAt);
  const tradeDateRaw = firstDefined(raw, ["trade_date", "trading_date", "date"]);
  const tradeDate = tradeDateRaw ? String(tradeDateRaw).slice(0, 10) : null;
  return {
    ticker, price,
    open: numberOrNull(firstDefined(raw, ["open"])),
    high: numberOrNull(firstDefined(raw, ["high"])),
    low: numberOrNull(firstDefined(raw, ["low"])),
    volume: numberOrNull(firstDefined(raw, ["volume", "vol", "total_volume"])),
    changePercent: numberOrNull(firstDefined(raw, ["change_percent", "change_percentage", "change_pct", "changePercent"])),
    source: source || "unknown",
    quoteTimestamp: quoteTimestamp == null ? null : new Date(quoteTimestamp).toISOString(),
    retrievedAt: retrieved == null ? new Date().toISOString() : new Date(retrieved).toISOString(),
    tradeDate,
    timestampVerified: quoteTimestamp != null,
    timestampKind
  };
}

function numberOrNull(v) {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function isEgyptSession(now = Date.now()) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(now));
  const get = k => parts.find(p => p.type === k)?.value;
  const day = get("weekday");
  const minute = Number(get("hour")) * 60 + Number(get("minute"));
  return ["Sun", "Mon", "Tue", "Wed", "Thu"].includes(day) && minute >= 600 && minute < 870;
}

function validateQuote(quote, now = Date.now()) {
  if (!quote) return { valid: false, reason: "missing_quote", freshness: "missing" };
  const rule = PROVIDERS[quote.source];
  if (!rule) return { valid: false, reason: "provider_not_approved_for_intraday", freshness: "unverified" };
  const ts = parseTimestamp(quote.quoteTimestamp);
  if (!ts) return { valid: false, reason: "source_timestamp_missing", freshness: "unverified" };
  if (!["trade_timestamp", "quote_timestamp"].includes(String(quote.timestampKind || "").toLowerCase())) {
    return { valid: false, reason: "provider_snapshot_is_not_per_security_trade_time", freshness: "unverified" };
  }
  if (rule.realTime !== true) {
    return { valid: false, reason: "provider_not_verified_realtime_feed", freshness: "unverified" };
  }
  const ageMinutes = (now - ts) / 60000;
  if (ageMinutes < -2) return { valid: false, reason: "source_timestamp_in_future", freshness: "invalid" };
  if (ageMinutes > rule.maxQuoteAgeMinutes) return { valid: false, reason: "quote_too_old", freshness: "stale", ageMinutes };
  if (!quote.tradeDate) return { valid: false, reason: "trade_date_missing", freshness: "unverified", ageMinutes };
  const cairoDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(now));
  if (quote.tradeDate !== cairoDate) return { valid: false, reason: "not_current_cairo_trade_date", freshness: "historical", ageMinutes };
  if (!isEgyptSession(now)) return { valid: false, reason: "outside_egx_session", freshness: "out_of_session", ageMinutes };
  return { valid: true, reason: null, freshness: rule.mode === "delayed" ? "delayed" : rule.mode === "realtime" ? "realtime" : "periodic", ageMinutes, providerDelayMinutes: rule.declaredDelayMinutes || null, timestampKind: quote.timestampKind || "unknown" };
}

function buildLiveSnapshot(quotes, provider, retrievedAt = Date.now()) {
  const normalized = (Array.isArray(quotes) ? quotes : [])
    .map(q => normalizeQuote(q, provider, retrievedAt)).filter(Boolean);
  const now = parseTimestamp(retrievedAt) || Date.now();
  const validated = normalized.map(q => ({ ...q, validation: validateQuote(q, now) }));
  return {
    schemaVersion: 2,
    generatedAt: new Date(now).toISOString(),
    source: provider,
    quotes: validated,
    validIntradayCount: validated.filter(q => q.validation.valid).length,
    invalidIntradayCount: validated.filter(q => !q.validation.valid).length
  };
}

module.exports = { PROVIDERS, parseTimestamp, normalizeQuote, validateQuote, buildLiveSnapshot, isEgyptSession };
