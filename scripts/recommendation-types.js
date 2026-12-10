"use strict";

/*
 * Recommendation families are deliberately separated by the evidence they require.
 * This module never promotes a delayed/unverified quote to real-time.
 */
const TYPES = Object.freeze({
  EOD: "end_of_day",
  SWING: "swing",
  DELAYED: "delayed_intraday",
  REALTIME: "real_time_intraday"
});

function classifyDailyHistory(rows, cairoToday) {
  if (!Array.isArray(rows) || rows.length < 60) return { eligible: false, reason: "insufficient_daily_history" };
  const sorted = rows.filter(x => x && x.d && Number.isFinite(+x.c) && +x.c > 0).slice().sort((a,b) => String(a.d).localeCompare(String(b.d)));
  if (sorted.length < 60) return { eligible: false, reason: "insufficient_valid_daily_bars" };
  const latest = sorted[sorted.length - 1];
  if (String(latest.d) >= String(cairoToday)) return { eligible: false, reason: "latest_bar_not_confirmed_completed_session", latestBarDate: latest.d };
  return { eligible: true, type: TYPES.EOD, latestCompletedBarDate: latest.d, bars: sorted };
}

function classifySwing(historyRows, cairoToday) {
  const base = classifyDailyHistory(historyRows, cairoToday);
  if (!base.eligible) return base;
  if (base.bars.length < 120) return { eligible: false, reason: "insufficient_swing_history" };
  return { eligible: true, type: TYPES.SWING, latestCompletedBarDate: base.latestCompletedBarDate, bars: base.bars };
}

function classifyIntradayQuote(quote, validation) {
  if (!quote || !validation || !validation.valid) return { eligible: false, reason: validation && validation.reason || "quote_not_validated" };
  if (validation.freshness === "delayed") return { eligible: true, type: TYPES.DELAYED, freshness: "delayed", ageMinutes: validation.ageMinutes, source: quote.source };
  if (validation.freshness === "periodic") return { eligible: true, type: TYPES.DELAYED, freshness: "periodic", ageMinutes: validation.ageMinutes, source: quote.source };
  return { eligible: false, reason: "provider_not_certified_realtime" };
}

function realtimeCapability(providerProfile) {
  if (!providerProfile || providerProfile.realTime !== true || providerProfile.timestampedTrades !== true || providerProfile.intradayBars !== true) {
    return { enabled: false, reason: "realtime_feed_not_proven" };
  }
  return { enabled: true, type: TYPES.REALTIME };
}

module.exports = { TYPES, classifyDailyHistory, classifySwing, classifyIntradayQuote, realtimeCapability };
