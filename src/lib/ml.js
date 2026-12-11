/* ML — منقول حرفيًا من التطبيق الأصلي (انحدار لوجستي داخل المتصفح)
   16 سمة فنية · تدريب على سنة تاريخ · توقع صعود 20 جلسة لأسهم الشريعة */

export const ML_FEATS = ["عائد ٥ جلسات","عائد ١٠ جلسات","عائد ٢٠ جلسة","الموقع من SMA20","تقاطع SMA20/50","RSI","الموقع من مدى ١٢٠ جلسة","التقلب","نسبة السيولة ٥/٢٠","زخم ٦ شهور","هيستوجرام MACD","z-score بولنجر","الموقع من SMA50","عائد ٦٠ جلسة","RSI قصير","ميل الاتجاه"];

const mean = a => a.reduce((x, y) => x + y, 0) / a.length;

function mlFeatures(c, v) {
  const n = c.length; if (n < 60) return null;
  const last = c[n - 1];
  const sma = k => mean(c.slice(-k));
  const vol = k => { const a = c.slice(-k), m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) * (x - m)))) };
  const ret = k => (last - c[n - 1 - k]) / c[n - 1 - k] * 100;
  let g = 0, l = 0;
  for (let i = n - 14; i < n; i++) { const d = c[i] - c[i - 1]; if (d > 0) g += d; else l -= d }
  const rsi = g + l === 0 ? 50 : 100 - 100 / (1 + (g / 14) / ((l / 14) || 1e-9));
  let g7 = 0, l7 = 0;
  for (let i = n - 7; i < n; i++) { const d = c[i] - c[i - 1]; if (d > 0) g7 += d; else l7 -= d }
  const rsi7 = g7 + l7 === 0 ? 50 : 100 - 100 / (1 + (g7 / 7) / ((l7 / 7) || 1e-9));
  const hi = Math.max.apply(null, c.slice(-120)), lo = Math.min.apply(null, c.slice(-120));
  const pavg = k => { const a = (v || []).slice(-k).filter(x => x > 0); return a.length ? mean(a) : null };
  const m5 = pavg(5), m20 = pavg(20);
  const vr = (m5 != null && m20 != null && m20 > 0) ? m5 / m20 : 1;
  const r120 = n >= 121 ? ret(120) : 0;
  const emas = (a, k) => { const al = 2 / (k + 1), o = [a[0]]; for (let i = 1; i < a.length; i++) o.push(al * a[i] + (1 - al) * o[i - 1]); return o };
  const e12 = emas(c, 12), e26 = emas(c, 26);
  const md = e12.map((x, i) => x - e26[i]), sg = emas(md, 9);
  const macdH = (md[n - 1] - sg[n - 1]) / last * 100;
  const s20 = sma(20), std20 = vol(20);
  const bollZ = (last - s20) / (std20 || 1e-9);
  const s20p = n >= 25 ? mean(c.slice(-25, -5)) : s20;
  const slope = (s20 - s20p) / last * 100;
  const r60 = n >= 61 ? ret(60) : 0;
  return [ret(5), ret(10), ret(20), (last / s20 - 1) * 100, (s20 / sma(50) - 1) * 100, rsi, (last - lo) / ((hi - lo) || 1e-9) * 100, std20 / last * 100, vr, r120, macdH, bollZ, (last / sma(50) - 1) * 100, r60, rsi7, slope];
}

const mlGet = () => {
  try { const x = JSON.parse(localStorage.getItem("egx_ml_db")); if (x && typeof x === "object") return { days: x.days || {}, model: x.model || null } } catch (e) {}
  return { days: {}, model: null };
};
const mlSet = db => { try { localStorage.setItem("egx_ml_db", JSON.stringify(db)) } catch (e) {} };

/* لقطة يومية للإغلاقات — hist: {sym:candles} */
export function mlDaily(histMap, liveMap) {
  const db = mlGet();
  const d = new Date();
  const key = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const p = {};
  Object.keys(histMap).forEach(s => {
    const arr = histMap[s]; const last = arr && arr.length ? arr[arr.length - 1] : null;
    if (!last || !last.c) return;
    const q = liveMap && liveMap[s];
    p[s] = (q && q.price) ? q.price : last.c;
  });
  if (Object.keys(p).length < 10) return { n: Object.keys(db.days).length };
  db.days[key] = p;
  const ks = Object.keys(db.days).sort();
  while (ks.length > 500) delete db.days[ks.shift()];
  mlSet(db);
  return { n: Object.keys(db.days).length };
}

function mlCV(candles) {
  const h = [], v = [];
  (candles || []).forEach(x => { if (x && x.c != null && x.c > 0) { h.push(x.c); v.push(x && x.v != null && x.v > 0 ? x.v : 0) } });
  return { h, v };
}

function mlSamples(histMap) {
  const samples = [];
  Object.keys(histMap || {}).forEach(sym => {
    const candles = (histMap[sym] || []).filter(x => x && x.d && /^\\d{4}-\\d{2}-\\d{2}$/.test(x.d) && x.c > 0);
    const h = candles.map(x => x.c), vols = candles.map(x => x.v || 0);
    if (h.length < 76) return;
    for (let t = 55; t < h.length - 20; t++) {
      const features = mlFeatures(h.slice(0, t + 1), vols.slice(0, t + 1));
      if (features && features.every(Number.isFinite)) {
        samples.push({ date: candles[t].d, x: features, y: h[t + 20] > h[t] ? 1 : 0 });
      }
    }
  });
  samples.sort((a, b) => a.date.localeCompare(b.date));
  return samples;
}

/* اختبار زمني عالمي مع فجوة 20 جلسة لمنع تسرب أفق الهدف إلى الاختبار */
export function mlTrain(histMap) {
  const samples = mlSamples(histMap);
  const dates = [...new Set(samples.map(x => x.date))].sort();
  if (samples.length < 400 || dates.length < 100) {
    return { err: "البيانات المؤرخة غير كافية لاختبار زمني مستقل (400 عينة و100 جلسة على الأقل)." };
  }
  const split = Math.floor(dates.length * 0.8);
  const trainEnd = Math.max(1, split - 20);
  const trainDates = new Set(dates.slice(0, trainEnd));
  const testDates = new Set(dates.slice(split));
  const train = samples.filter(x => trainDates.has(x.date));
  const test = samples.filter(x => testDates.has(x.date));
  if (train.length < 300 || test.length < 50) return { err: "عدد عينات التدريب أو الاختبار أقل من الحد المطلوب بعد فترة العزل الزمنية." };

  const D = train[0].x.length;
  const mu = new Array(D).fill(0), sigma = new Array(D).fill(0);
  for (const row of train) for (let k = 0; k < D; k++) mu[k] += row.x[k] / train.length;
  for (const row of train) for (let k = 0; k < D; k++) sigma[k] += Math.pow(row.x[k] - mu[k], 2) / train.length;
  for (let k = 0; k < D; k++) sigma[k] = Math.sqrt(sigma[k]) || 1;
  const scale = x => x.map((v, k) => (v - mu[k]) / sigma[k]);
  const Xtr = train.map(x => scale(x.x)), Ytr = train.map(x => x.y);
  const Xte = test.map(x => scale(x.x)), Yte = test.map(x => x.y);
  const sig = z => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
  let w = new Array(D).fill(0), b = 0;
  const rate = 0.08;
  for (let epoch = 0; epoch < 300; epoch++) {
    const gw = new Array(D).fill(0); let gb = 0;
    for (let i = 0; i < Xtr.length; i++) {
      let z = b; for (let k = 0; k < D; k++) z += w[k] * Xtr[i][k];
      const error = sig(z) - Ytr[i];
      for (let k = 0; k < D; k++) gw[k] += error * Xtr[i][k];
      gb += error;
    }
    for (let k = 0; k < D; k++) w[k] -= rate * (gw[k] / Xtr.length + 0.001 * w[k]);
    b -= rate * gb / Xtr.length;
  }
  let correct = 0, positives = 0;
  for (let i = 0; i < Xte.length; i++) {
    let z = b; for (let k = 0; k < D; k++) z += w[k] * Xte[i][k];
    if ((sig(z) >= 0.5 ? 1 : 0) === Yte[i]) correct++;
    if (Yte[i]) positives++;
  }
  const base = Math.max(positives, Yte.length - positives) / Yte.length * 100;
  const model = {
    w, b, mu, sigma, acc: correct / Yte.length * 100, base,
    n: samples.length, nTrain: train.length, nTest: test.length,
    trainThrough: dates[trainEnd - 1], testFrom: dates[split], testTo: dates[dates.length - 1],
    at: Date.now()
  };
  const db = mlGet(); db.model = model; mlSet(db);
  return { model };
}

/* احتمالية صعود خلال 20 جلسة لسهم معين */
export function mlProb(sym, candles) {
  const db = mlGet(); if (!db.model || !db.model.w) return null;
  const cv = mlCV(candles);
  const f = mlFeatures(cv.h, cv.v); if (!f) return null;
  let z = db.model.b;
  for (let k = 0; k < db.model.w.length && k < f.length; k++) {
    const mu = db.model.mu?.[k] || 0;
    const sigma = db.model.sigma?.[k] || 1;
    z += db.model.w[k] * ((f[k] - mu) / (sigma || 1));
  }
  return 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
}

export function trainedModel() { return mlGet().model }
