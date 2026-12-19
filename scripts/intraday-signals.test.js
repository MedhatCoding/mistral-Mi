"use strict";
const assert = require("node:assert/strict");
const { buildIntradaySignals } = require("./intraday-signals");
const now = Date.parse("2026-12-10T11:00:00+02:00");
function bar(date, minute, price, volume) {
  const h = Math.floor(minute/60), m=minute%60;
  const ts = Date.parse(date+"T"+String(h).padStart(2,"0")+":"+String(m).padStart(2,"0")+":00+02:00");
  return { ts, open:price-0.02, high:price+0.03, low:price-0.03, close:price, volume, vwap:price-0.01 };
}
const bars=[];
for (const date of ["2026-12-07","2026-12-08","2026-12-09"]) {
  for(let m=600;m<=660;m++) bars.push(bar(date,m,100+(m-600)*0.001,100));
}
for(let m=600;m<=660;m++) bars.push(bar("2026-12-10",m,100+(m-600)*0.02,m<615?100:1200));
const snapshot={enabled:true,isRealtime:true,bars:{COMI:bars}};
const result=buildIntradaySignals(snapshot,["COMI"],now,{minPriorSessions:3,maxBarAgeMinutes:3,minRelativeVolume:1.5,minMomentumPct:0.5});
assert.equal(result.enabled,true);
assert.equal(result.candidateCount,1);
assert.ok(result.list[0].relativeVolume>1.5);
assert.ok(result.list[0].currentTurnoverEgp>=5000000);
assert.ok(result.list[0].price>result.list[0].openingRangeHigh);
assert.equal(result.source,"datacedar_1m_bars");
const stale=buildIntradaySignals({enabled:true,isRealtime:true,bars:{COMI:bars.map(b=>({...b,ts:b.ts-20*60000}))}},["COMI"],now,{minPriorSessions:3,maxBarAgeMinutes:3});
assert.equal(stale.list.length,0);
const disabled=buildIntradaySignals({enabled:false,reason:"missing_key",bars:{}},["COMI"],now);
assert.equal(disabled.enabled,false);
const historical=buildIntradaySignals({enabled:true,isRealtime:false,dataType:"historical_one_minute_bars_not_realtime_feed",bars:{COMI:bars}},["COMI"],now);
assert.equal(historical.enabled,false);
assert.equal(historical.reason,"provider_is_historical_not_realtime");
assert.equal(historical.list.length,0);
console.log("intraday signal tests: 9 assertions passed");
