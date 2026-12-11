"use client";

/* 🛰️ كارت توصيات السيرفر — من picks.json على فرع picks */
import { useEffect, useState } from "react";
import { fetchJSON, cachedJSON, timeAgoAr } from "@/lib/fetchJSON";
import { RAW, BRANCHES } from "@/lib/repo";

export type SPick = {
  s: string; n: string; p: number; type?: string; chg?: number; pr?: string;
  cls?: string; em?: string; st?: number; sc?: number; scoreLabel?: string;
  stop?: number; t1?: number; sup?: number | null; res?: number | null;
  risk?: string; bt?: { method?: string; sampleCount?: number; wins?: number; losses?: number; winRatePct?: number | null; averageNetReturnPct?: number | null; totalNetReturnPct?: number; profitFactor?: number | null; maxDrawdownPct?: number; feeBpsPerSide?: number; slippageBpsPerSide?: number; assumptionsLabel?: string } | null;
};
export type Picks = { t: number; src?: string; recommendationType?: string; priceSource?: string; historyAsOf?: string | null; dataStatus?: string; dataReason?: string; swingBuys?: SPick[]; swingSells?: SPick[]; intradayEnabled?: boolean; buys: SPick[]; sells: SPick[] };

const URL = RAW(BRANCHES.picks, "picks.json");
const dataAge = (p?: Picks | null) => {
  if (!p?.t) return Number.POSITIVE_INFINITY;
  if (p.recommendationType === "end_of_day_and_swing") {
    const sessionEnd = p.historyAsOf ? Date.parse(p.historyAsOf + "T23:59:59+02:00") : NaN;
    return Number.isFinite(sessionEnd) ? Date.now() - sessionEnd : Number.POSITIVE_INFINITY;
  }
  return Date.now() - p.t;
};

const rec = (x: SPick) => {
  const c = x.cls || (x.pr && x.pr.indexOf("قوي") > -1 ? "rec-strongbuy" : "rec-buy");
  const color = c.indexOf("sell") > -1 ? "var(--red)" : c.indexOf("hold") > -1 ? "var(--amber)" : "var(--green)";
  return { c, color };
};

export function PickCard({ x }: { x: SPick }) {
  const { color } = rec(x);
  const d = (x.t1 ?? 0) - x.p, dd = x.p - (x.stop ?? 0);
  const rr = dd > 0 ? (d / dd).toFixed(1) : "—";
  return (
    <div className="card" style={{ margin: 0, background: "var(--card2)" }}>
      <b>{x.s}</b> · {x.n} <span className="badge">{x.type === "swing" ? "اتجاه متوسط" : x.type === "end_of_day_warning" || x.type === "swing_warning" ? "تحذير" : "إغلاق يومي"}</span>
      <div className="metrics">
        <div>آخر سعر: <b className="num">{x.p}</b>{x.chg != null ? <span style={{ color: x.chg >= 0 ? "var(--green)" : "var(--red)" }}> ({x.chg >= 0 ? "+" : ""}{x.chg.toFixed(2)}%)</span> : null}</div>
        <div style={{ color }}>{x.pr || "مرشح"}</div>
        <div>🎯 هدف: <span className="num">{x.t1 ?? "—"}</span></div>
        <div>🛑 وقف: <span className="num" style={{ color: "var(--red)" }}>{x.stop ?? "—"}</span></div>
        <div>عائد/مخاطرة: 1:{rr}{x.sup != null ? " · دعم " + x.sup : ""}{x.res != null ? " · مقاومة " + x.res : ""}</div>
        {x.sc != null && <div>الدرجة الفنية: <b className="num">{x.sc}</b> <span className="muted small">وليست نسبة نجاح</span></div>}
        {x.bt && <div className="small muted" style={{ marginTop: 4 }}>
          اختبار تاريخي متتابع: {x.bt.sampleCount} صفقة · {x.bt.winRatePct == null ? "لا توجد نسبة كافية" : "نجاح " + x.bt.winRatePct.toFixed(1) + "%"} · {x.bt.profitFactor == null ? "PF غير محسوب" : "PF " + x.bt.profitFactor.toFixed(2)} · أقصى تراجع {x.bt.maxDrawdownPct.toFixed(1)}%
          <div>{x.bt.assumptionsLabel} (عمولة {x.bt.feeBpsPerSide} نقطة أساس/جانب + انزلاق {x.bt.slippageBpsPerSide} نقطة أساس/جانب).</div>
        </div>}
        {x.bt && <div style={{ borderTop: "1px solid var(--border)", paddingTop: 6, marginTop: 4 }}>\n          <b>اختبار تاريخي Walk-forward:</b> {x.bt.sampleCount ?? 0} صفقة · نجاح {x.bt.winRatePct == null ? "—" : x.bt.winRatePct.toFixed(1) + "%"} · عائد كلي {x.bt.totalNetReturnPct == null ? "—" : x.bt.totalNetReturnPct.toFixed(1) + "%"} · أقصى تراجع {x.bt.maxDrawdownPct == null ? "—" : x.bt.maxDrawdownPct.toFixed(1) + "%"}\n          <div className="muted small">Profit Factor: {x.bt.profitFactor == null ? "—" : x.bt.profitFactor.toFixed(2)} · {x.bt.assumptionsLabel || "تكاليف افتراضية"}</div>\n          {(x.bt.sampleCount ?? 0) < 20 && <div className="muted small" style={{ color: "var(--amber)" }}>العينة صغيرة؛ لا تعتمد على النتيجة إحصائيًا.</div>}\n        </div>}
      </div>
    </div>
  );
}

export default function ServerPicksCard() {
  const [data, setData] = useState<Picks | null>(null);
  const [stale, setStale] = useState(false);
  const [state, setState] = useState<"loading" | "ok" | "fail" | "stale">("loading");

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const j = await fetchJSON<Picks>(URL, 15000);
      if (!alive) return;
      if (j && (j.dataStatus === "stale_history" || (dataAge(j) >= 0 && dataAge(j) <= 7 * 24 * 60 * 60 * 1000))) { setData(j); setStale(false); setState("ok"); }
      else if (j && j.t) { setData(null); setStale(true); setState("stale"); }
      else {
        const c = cachedJSON<Picks>(URL);
        if (c && dataAge(c.j) >= 0 && dataAge(c.j) <= 7 * 24 * 60 * 60 * 1000) { setData(c.j); setStale(true); setState("ok"); }
        else if (c) { setData(null); setStale(true); setState("stale"); }
        else setState("fail");
      }
    };
    load();
    const id = setInterval(load, 10 * 60 * 1000);
    return () => { alive = false; clearInterval(id); };
  }, []);

  return (
    <div className="card">
      <div className="row-between">
        <h3>📊 توصيات الإغلاق والاتجاه</h3>
        {data && <span className="muted small">{stale ? "💾 " : "🛰️ "}{timeAgoAr(data.t)}</span>}
      </div>
      {state === "loading" && <p className="muted small">⏳ جارٍ جلب توصيات السيرفر…</p>}
      {state === "fail" && (
        <p className="muted small">⚠️ لا توجد توصيات من السيرفر حاليًا.</p>
      )}
      {state === "stale" && (
        <p className="muted small">⚠️ بيانات التوصيات تجاوزت فترة صلاحيتها؛ أخفيناها.</p>
      )}
      {state === "ok" && data && (
        <>
          <p className="muted small">هذه توصيات مبنية على آخر شموع يومية مكتملة، وليست إشارات لحظية. {data.historyAsOf ? "آخر جلسة تاريخية: " + data.historyAsOf : ""}</p>
          {data.dataStatus === "stale_history" && <p className="muted small">⚠️ {data.dataReason || "البيانات التاريخية قديمة؛ تم إيقاف التوصيات."}</p>}\n          {data.intradayEnabled === false && <p className="muted small">⏸️ توصيات المضاربة أثناء الجلسة متوقفة مؤقتًا؛ لا تتوفر حاليًا شموع Intraday موثقة تكفي للتحليل ومقارنة الحجم عند نفس توقيت الجلسة.</p>}
          {stale && <p className="muted small">⚠️ السيرفر مش رد — دي آخر نسخة محفوظة ({timeAgoAr(data.t)})</p>}
          <h4 style={{ color: "var(--green)", margin: "8px 0" }}>🟢 فرص الشراء ({data.buys?.length || 0})</h4>
          <div className="grid3">
            {(data.buys || []).map((x) => <PickCard key={x.s} x={x} />)}
            {!data.buys?.length && <p className="muted small">مفيش فرص شراء قوية دلوقتي.</p>}
          </div>
          {(data.swingBuys || []).length > 0 && (
            <>
              <h4 style={{ color: "var(--green)", margin: "14px 0 8px" }}>📈 فرص الاتجاه المتوسط (120 جلسة فأكثر)</h4>
              <div className="grid3">{(data.swingBuys || []).map((x) => <PickCard key={"swing-" + x.s} x={x} />)}</div>
            </>
          )}
          {(data.sells || []).length > 0 && (
            <>
              <h4 style={{ color: "var(--red)", margin: "12px 0 8px" }}>🔴 تحذيرات البيع ({data.sells.length})</h4>
              <div className="grid3">{data.sells.map((x) => <PickCard key={x.s} x={x} />)}</div>
            </>
          )}
          {(data.swingSells || []).length > 0 && (
            <>
              <h4 style={{ color: "var(--red)", margin: "12px 0 8px" }}>⚠️ تحذيرات الاتجاه المتوسط</h4>
              <div className="grid3">{(data.swingSells || []).map((x) => <PickCard key={"swing-sell-" + x.s} x={x} />)}</div>
            </>
          )}
        </>
      )}
    </div>
  );
}