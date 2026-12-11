"use strict";
function runWalkForwardBacktest(candles, analyze, options = {}) {
  const feeBpsPerSide = Number.isFinite(options.feeBpsPerSide) ? options.feeBpsPerSide : 15;
  const slippageBpsPerSide = Number.isFinite(options.slippageBpsPerSide) ? options.slippageBpsPerSide : 10;
  const maxHoldingSessions = Number.isFinite(options.maxHoldingSessions) ? options.maxHoldingSessions : 30;
  const minTrainingSessions = Number.isFinite(options.minTrainingSessions) ? options.minTrainingSessions : 60;
  const minScore = Number.isFinite(options.minScore) ? options.minScore : 2;
  const a = Array.isArray(candles) ? candles : [];
  const trades = [];
  let i = minTrainingSessions;
  while (i < a.length - 1) {
    let signal = null;
    try { signal = analyze(a.slice(0, i + 1)); } catch (_) {}
    if (!signal || !(signal.sc >= minScore) || !String(signal.rec || "").includes("شراء")) { i++; continue; }
    const entryBar = a[i + 1];
    const rawEntry = Number(entryBar && (entryBar.o > 0 ? entryBar.o : entryBar.c));
    const stop = Number(signal.stop), target = Number(signal.t1);
    if (!(rawEntry > 0) || !(stop > 0) || !(target > rawEntry) || !(stop < rawEntry)) { i++; continue; }
    const buyFill = rawEntry * (1 + slippageBpsPerSide / 10000);
    let exitIndex = Math.min(a.length - 1, i + maxHoldingSessions);
    let rawExit = Number(a[exitIndex].c), exitReason = "time_exit";
    for (let j = i + 1; j <= exitIndex; j++) {
      const bar = a[j] || {}, open = Number(bar.o || bar.c), low = Number(bar.l || bar.c), high = Number(bar.h || bar.c);
      if (open <= stop) { exitIndex = j; rawExit = open; exitReason = "gap_stop"; break; }
      if (open >= target) { exitIndex = j; rawExit = target; exitReason = "target"; break; }
      if (low <= stop) { exitIndex = j; rawExit = stop; exitReason = "stop"; break; }
      if (high >= target) { exitIndex = j; rawExit = target; exitReason = "target"; break; }
    }
    if (!(rawExit > 0)) { i++; continue; }
    const sellFill = rawExit * (1 - slippageBpsPerSide / 10000);
    const netReturn = (sellFill * (1 - feeBpsPerSide / 10000)) / (buyFill * (1 + feeBpsPerSide / 10000)) - 1;
    trades.push({ entryDate: entryBar.d || null, exitDate: a[exitIndex] && a[exitIndex].d || null, entry: buyFill, exit: sellFill, netReturn, exitReason, holdingSessions: exitIndex - i });
    i = exitIndex + 1;
  }
  let equity = 1, peak = 1, maxDrawdown = 0, grossWins = 0, grossLosses = 0, sum = 0, wins = 0;
  for (const trade of trades) {
    sum += trade.netReturn;
    if (trade.netReturn > 0) { wins++; grossWins += trade.netReturn; } else grossLosses += Math.abs(trade.netReturn);
    equity *= 1 + trade.netReturn; peak = Math.max(peak, equity);
    maxDrawdown = Math.max(maxDrawdown, peak > 0 ? (peak - equity) / peak : 0);
  }
  return {
    method: "sequential_walk_forward_next_open_stop_first", sampleCount: trades.length, wins, losses: trades.length - wins,
    winRatePct: trades.length ? wins / trades.length * 100 : null,
    averageNetReturnPct: trades.length ? sum / trades.length * 100 : null,
    totalNetReturnPct: (equity - 1) * 100,
    profitFactor: grossLosses > 0 ? grossWins / grossLosses : grossWins > 0 ? null : 0,
    maxDrawdownPct: maxDrawdown * 100, feeBpsPerSide, slippageBpsPerSide,
    assumptionsLabel: "تكاليف افتراضية قابلة للتعديل وليست رسوم وسيط مؤكدة", trades
  };
}
module.exports = { runWalkForwardBacktest };
