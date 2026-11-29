"use client";

/* مختبر المحفظة الكمي — تتم مطابقة كل عوائد الأسهم حسب تاريخ الجلسة */
import { useEffect, useMemo, useState } from "react";
import { corrLab, monteCarlo, markowitz } from "@/lib/quant";
import { NAMES } from "@/lib/names";
import { SHARIA } from "@/lib/engine";
import { RAW, BRANCHES } from "@/lib/repo";
import { fetchJSON } from "@/lib/fetchJSON";

type Candle = { d?: string; o?: number; h?: number; l?: number; c: number; v?: number };
type Hist = { stocks?: Record<string, Candle[]> };
type Holding = { t: string; qty: number; avg: number };
type Series = Record<string, Record<string, number>>;

const NF = (v: number) => v == null ? "—" : v.toFixed(2);

export default function QuantLab() {
  const [series, setSeries] = useState<Series>({});
  const [holdings, setHoldings] = useState<Holding[]>([]);
  const [corr, setCorr] = useState<any>(null);
  const [mc, setMc] = useState<any>(null);
  const [mk, setMk] = useState<any>(null);
  const [busy, setBusy] = useState("");
  const [dataError, setDataError] = useState("");

  useEffect(() => {
    fetchJSON<Hist>(RAW(BRANCHES.hist, "hist.json"), 30000).then(hist => {
      const mapped: Series = {};
      Object.entries(hist?.stocks || {}).forEach(([symbol, candles]) => {
        const byDate: Record<string, number> = {};
        (candles || []).forEach(c => {
          if (c?.d && /^\d{4}-\d{2}-\d{2}$/.test(c.d) && Number.isFinite(c.c) && c.c > 0) byDate[c.d] = c.c;
        });
        if (Object.keys(byDate).length >= 60) mapped[symbol] = byDate;
      });
      setSeries(mapped);
      if (!Object.keys(mapped).length) setDataError("التاريخ لا يحتوي على 60 جلسة مؤرخة صالحة لكل سهم.");
    });
    try { setHoldings(JSON.parse(localStorage.getItem("egx_holdings") || "[]")) } catch {}
  }, []);

  const pickSyms = useMemo(() => {
    const held = holdings.map(h => h.t).filter(s => series[s]);
    if (held.length >= 2) return { syms: held, mode: "محفظتك الفعلية" };
    const ranked = Object.keys(series).filter(s => SHARIA.includes(s))
      .sort((a, b) => Object.keys(series[b]).length - Object.keys(series[a]).length).slice(0, 15);
    return { syms: ranked, mode: "نموذج عرض لأشهر الأسهم المتوافقة — أضف أسهمك لتحليل محفظتك" };
  }, [series, holdings]);

  const aligned = useMemo(() => {
    const syms = pickSyms.syms;
    if (!syms.length) return { closes: {} as Record<string, number[]>, dates: [] as string[] };
    let common = Object.keys(series[syms[0]] || {});
    for (const sym of syms.slice(1)) {
      const available = series[sym] || {};
      common = common.filter(date => available[date] != null);
    }
    common.sort();
    const dates = common.slice(-240);
    const closes: Record<string, number[]> = {};
    syms.forEach(sym => { closes[sym] = dates.map(date => series[sym][date]); });
    return { closes, dates };
  }, [series, pickSyms.syms]);

  const runCorr = () => {
    if (aligned.dates.length < 30) { setCorr({ err: "لا توجد 30 جلسة مشتركة مؤرخة على الأقل بين الأسهم المختارة." }); return; }
    setBusy("corr");
    setTimeout(() => { setCorr(corrLab(pickSyms.syms, aligned.closes, holdings.length >= 2 ? holdings : null, null)); setBusy(""); }, 50);
  };
  const runMc = () => {
    if (pickSyms.syms.length < 2 || aligned.dates.length < 80) { setMc({ err: "مطلوب سهمان على الأقل و80 جلسة مشتركة مؤرخة." }); return; }
    setBusy("mc");
    setTimeout(() => {
      const held = holdings.filter(h => aligned.closes[h.t]);
      let weights = pickSyms.syms.map(() => 1 / pickSyms.syms.length);
      if (held.length >= 2 && pickSyms.mode === "محفظتك الفعلية") {
        const values = held.map(h => h.qty * h.avg);
        const total = values.reduce((a, b) => a + b, 0) || 1;
        weights = held.map(h => h.qty * h.avg / total);
      }
      setMc(monteCarlo(pickSyms.syms, aligned.closes, weights)); setBusy("");
    }, 50);
  };
  const runMk = () => {
    if (aligned.dates.length < 30) { setMk({ err: "مطلوب 30 جلسة مشتركة مؤرخة على الأقل." }); return; }
    setBusy("mk"); setTimeout(() => { setMk(markowitz(pickSyms.syms, aligned.closes)); setBusy(""); }, 50);
  };

  return (
    <>
      {dataError && <div className="warn-box">{dataError}</div>}
      <div className="card">
        <h3>🔗 مصفوفة الارتباط ودرجة التنويع</h3>
        <p className="small muted" style={{ lineHeight: 1.8, margin: "6px 0 10px" }}>
          العوائد اليومية مطابقة حسب تاريخ الجلسة الفعلي، وليست حسب ترتيب الصفوف · {pickSyms.mode} · {aligned.dates.length} جلسة مشتركة.
        </p>
        <button className="btn primary mini" onClick={runCorr} disabled={busy === "corr"}>{busy === "corr" ? "⏳…" : "🔗 احسب الارتباط والتنويع"}</button>
        {corr?.err && <p className="small" style={{ color: "var(--amber)", marginTop: 8 }}>⚠️ {corr.err}</p>}
        {corr && !corr.err && <div style={{ marginTop: 12 }}>
          {corr.avgR != null && <p className="small" style={{ marginBottom: 8 }}>متوسط الارتباط: <b>{corr.avgR.toFixed(2)}</b></p>}
          <div dangerouslySetInnerHTML={{ __html: corr.svg }} />
          {corr.grade && <p className="small" style={{ marginTop: 8 }}>تركيز المحفظة (HHI): <b>{NF(corr.hhi)}</b> · درجة التنويع: <b>{corr.grade}</b></p>}
          {corr.cands?.length > 0 && <p className="small" style={{ marginTop: 8, lineHeight: 2 }}>💡 أسهم أقل ارتباطًا: {corr.cands.map((x: any) => (NAMES[x.s] || x.s) + " · " + x.avg.toFixed(2)).join(" · ")}</p>}
          <p className="small" style={{ color: "var(--amber)", marginTop: 8 }}>⚠️ الارتباط تاريخي وبيتغير مع الوقت.</p>
        </div>}
      </div>
      <div className="card">
        <h3>🎲 محاكاة مونت كارلو — 2000 سيناريو</h3>
        <p className="small muted" style={{ lineHeight: 1.8, margin: "6px 0 10px" }}>2000 مسار خلال 60 جلسة، باستخدام عوائد مشتركة متزامنة زمنيًا.</p>
        <button className="btn primary mini" onClick={runMc} disabled={busy === "mc"}>{busy === "mc" ? "⏳…" : "🎲 شغّل المحاكاة"}</button>
        {mc?.err && <p className="small" style={{ color: "var(--amber)", marginTop: 8 }}>⚠️ {mc.err}</p>}
        {mc && !mc.err && <div style={{ marginTop: 12 }}>
          <p className="small muted">{mc.label}</p>
          <div className="row" style={{ gap: 18, fontSize: 13.5, flexWrap: "wrap", margin: "8px 0" }}>
            <span>الوسيط بعد 60 جلسة: <b>{mc.medPct.toFixed(1)}%</b></span>
            <span>أسوأ 5%: <b>{mc.p5Pct.toFixed(1)}%</b></span>
            <span>أفضل 5%: <b>{mc.p95Pct.toFixed(1)}%</b></span>
            <span>احتمالية الخسارة: <b>{mc.pLoss.toFixed(0)}%</b></span>
          </div>
          <div dangerouslySetInnerHTML={{ __html: mc.svg }} />
          <p className="small" style={{ color: "var(--amber)", marginTop: 6 }}>⚠️ المحاكاة ليست ضمانًا للنتائج المستقبلية.</p>
        </div>}
      </div>
      <div className="card">
        <h3>🎯 محسّن ماركوفيتز — الأوزان المثلى</h3>
        <p className="small muted" style={{ lineHeight: 1.8, margin: "6px 0 10px" }}>4000 توزيع وزن على العوائد التاريخية المشتركة زمنيًا.</p>
        <button className="btn primary mini" onClick={runMk} disabled={busy === "mk"}>{busy === "mk" ? "⏳…" : "🎯 احسب الأوزان المثلى"}</button>
        {mk?.err && <p className="small" style={{ color: "var(--amber)", marginTop: 8 }}>⚠️ {mk.err}</p>}
        {mk && !mk.err && <div style={{ marginTop: 12 }}>
          <div className="row" style={{ gap: 18, fontSize: 13.5, flexWrap: "wrap", margin: "8px 0" }}>
            <span>عائد سنوي تقديري: <b>{mk.shp.rAnn.toFixed(1)}%</b></span>
            <span>مخاطرة سنوية: <b>{mk.shp.vAnn.toFixed(1)}%</b></span>
            <span>شارب: <b>{mk.shp.s.toFixed(2)}</b></span>
            <span>أقل مخاطرة: <b>{mk.mnv.vAnn.toFixed(1)}%</b></span>
          </div>
          <table><thead><tr><th>السهم</th><th>وزن أعلى شارب</th><th>وزن أقل مخاطرة</th></tr></thead>
            <tbody>{mk.rows.map((x: any) => <tr key={x.s}><td><b>{NAMES[x.s] || x.s}</b> <span className="muted small">{x.s}</span></td><td className="num">{(x.a * 100).toFixed(0)}%</td><td className="num">{(x.b * 100).toFixed(0)}%</td></tr>)}</tbody>
          </table>
          <p className="small" style={{ color: "var(--amber)", marginTop: 8 }}>⚠️ الأوزان تقديرات تاريخية وليست ضمانًا.</p>
        </div>}
      </div>
    </>
  );
}
