"use strict";
const { isEgyptSession } = require("./market-data");

function cairoParts(ts) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).formatToParts(new Date(ts));
  const get = k => parts.find(p => p.type === k)?.value;
  return { date: get("year") + "-" + get("month") + "-" + get("day"), minute: Number(get("hour")) * 60 + Number(get("minute")) };
}

function buildIntradaySignals(snapshot, allowedSymbols, now = Date.now(), options = {}) {
  const maxBarAgeMinutes = options.maxBarAgeMinutes ?? 3;
  const minPriorSessions = options.minPriorSessions ?? 3;
  const minRelativeVolume = options.minRelativeVolume ?? 1.5;
  const minMomentumPct = options.minMomentumPct ?? 0.5;
  const minTurnoverEgp = options.minTurnoverEgp ?? 5000000;
  if (!snapshot || snapshot.enabled !== true) {
    return { enabled: false, reason: snapshot?.reason || "feed_disabled_or_missing", source: "datacedar_1m", asOf: new Date(now).toISOString(), list: [] };
  }
  if (snapshot.isRealtime !== true) {
    return { enabled: false, reason: "provider_is_historical_not_realtime", source: "datacedar_1m", dataType: snapshot.dataType || "historical_one_minute_bars", asOf: new Date(now).toISOString(), list: [] };
  }
  if (!isEgyptSession(now)) {
    return { enabled: false, reason: "outside_egx_session", source: "datacedar_1m", asOf: new Date(now).toISOString(), list: [] };
  }
  const allowed = new Set((allowedSymbols || []).map(x => String(x).toUpperCase()));
  const list = [];
  const ageList = [];
  for (const [tickerRaw, rawBars] of Object.entries(snapshot.bars || {})) {
    const ticker = tickerRaw.toUpperCase();
    if (!allowed.has(ticker) || !Array.isArray(rawBars)) continue;
    const bars = rawBars.filter(b => b && Number.isFinite(+b.ts) && +b.close > 0 && +b.volume >= 0)
      .slice().sort((a,b) => +a.ts - +b.ts);
    if (!bars.length) continue;
    const groups = new Map();
    for (const bar of bars) {
      const p = cairoParts(+bar.ts);
      if (p.minute < 600 || p.minute >= 870) continue;
      if (!groups.has(p.date)) groups.set(p.date, []);
      groups.get(p.date).push({ ...bar, _minute: p.minute, _date: p.date });
    }
    const dates = [...groups.keys()].sort();
    if (dates.length < minPriorSessions + 1) continue;
    const today = cairoParts(now).date;
    if (dates[dates.length - 1] !== today) continue;
    const todayBars = groups.get(today) || [];
    if (todayBars.length < 16 || todayBars[0]._minute > 602) continue;
    const last = todayBars[todayBars.length - 1];
    const age = (now - +last.ts) / 60000;
    ageList.push(age);
    if (!Number.isFinite(age) || age < -1 || age > maxBarAgeMinutes) continue;
    const currentMinute = last._minute;
    if (currentMinute < 615) continue;

    const priorDates = dates.filter(d => d < today).slice(-minPriorSessions);
    if (priorDates.length < minPriorSessions) continue;
    const cumulative = dayBars => dayBars.filter(b => b._minute <= currentMinute).reduce((sum,b) => sum + (+b.volume || 0), 0);
    if (priorDates.some(d => !(groups.get(d) || []).length || groups.get(d)[0]._minute > 602)) continue;
    const priorVolumes = priorDates.map(d => cumulative(groups.get(d) || []));
    if (priorVolumes.some(v => !(v > 0))) continue;
    const baseline = priorVolumes.reduce((a,b) => a+b,0) / priorVolumes.length;
    const currentVolume = cumulative(todayBars);
    const currentTurnover = todayBars.filter(b => b._minute <= currentMinute).reduce((sum,b) => sum + (+b.close || 0) * (+b.volume || 0), 0);
    if (!(baseline > 0) || !(currentVolume > 0) || currentTurnover < minTurnoverEgp) continue;
    const relativeVolume = currentVolume / baseline;

    const first = todayBars[0];
    const sessionOpen = +first.open;
    if (!(sessionOpen > 0)) continue;
    const price = +last.close;
    const momentum = (price - sessionOpen) / sessionOpen * 100;
    const openingRange = todayBars.filter(b => b._minute < 615);
    if (openingRange.length < 5) continue;
    const openingHigh = Math.max(...openingRange.map(b => +b.high || +b.close));
    const openingLow = Math.min(...openingRange.map(b => +b.low || +b.close));
    const totalVolume = todayBars.reduce((s,b)=>s+(+b.volume||0),0);
    const weightedVwap = totalVolume > 0
      ? todayBars.reduce((s,b)=>s+((Number.isFinite(+b.vwap) && +b.vwap>0 ? +b.vwap : (+b.high + +b.low + +b.close)/3) * (+b.volume||0)),0) / totalVolume
      : null;
    if (momentum < minMomentumPct || relativeVolume < minRelativeVolume || !(price > openingHigh) || (weightedVwap && price <= weightedVwap)) continue;
    const stop = Math.min(openingLow > 0 ? openingLow : price * 0.985, price * 0.985);
    if (!(stop > 0 && stop < price)) continue;
    const target = price + (price - stop) * 1.6;
    list.push({
      ticker, price, source: "datacedar", timeframe: "1m",
      quoteTimestamp: new Date(+last.ts).toISOString(), barAgeMinutes: Math.round(age * 10) / 10,
      momentumPct: Math.round(momentum * 100) / 100,
      relativeVolume: Math.round(relativeVolume * 100) / 100,
      currentCumulativeVolume: currentVolume, baselineCumulativeVolume: Math.round(baseline), currentTurnoverEgp: Math.round(currentTurnover),
      vwap: weightedVwap == null ? null : Math.round(weightedVwap * 100) / 100,
      openingRangeHigh: Math.round(openingHigh * 100) / 100,
      stop: Math.round(stop * 100) / 100, target: Math.round(target * 100) / 100,
      riskReward: 1.6
    });
  }
  list.sort((a,b)=>b.relativeVolume*b.momentumPct-a.relativeVolume*a.momentumPct);
  return {
    enabled: true, source: "datacedar_1m_bars",
    dataType: "near_current_one_minute_bars_not_exchange_tick_feed",
    asOf: new Date(now).toISOString(), candidateCount: list.length,
    maxObservedBarAgeMinutes: ageList.length ? Math.max(...ageList) : null,
    baselineSessions: minPriorSessions, list: list.slice(0,5)
  };
}

module.exports = { buildIntradaySignals, cairoParts };
