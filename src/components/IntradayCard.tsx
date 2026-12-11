"use client";

/* ⚡ كارت مضاربة الجلسة — نفس بيانات فرع picks، مع fallback المحلي */
import { useEffect, useState } from "react";
import { fetchJSON, cachedJSON, timeAgoAr } from "@/lib/fetchJSON";
import { RAW, BRANCHES } from "@/lib/repo";

type Pick = {
  s: string; n: string; p: number; mom: number; vmul: number;
  stop: number; target: number; d?: string; quoteTimestamp?: string;
  barAgeMinutes?: number; vwap?: number | null; openingRangeHigh?: number; currentTurnoverEgp?: number;
};
type Intraday = { t: number; src?: string; eligible?: boolean; reason?: string; dataType?: string; list: Pick[] };

const URL = RAW(BRANCHES.picks, "intraday.json");

export default function IntradayCard() {
  const [data, setData] = useState<Intraday | null>(null);
  const [stale, setStale] = useState(false);
  const [state, setState] = useState<"loading" | "ok" | "empty" | "fail" | "stale">("loading");

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const j = await fetchJSON<Intraday>(URL);
      if (!alive) return;
      if (j && j.t) {
        if (Date.now() - j.t > 30 * 60 * 1000) { setData(null); setStale(true); setState("stale"); return; }
        setData(j); setStale(false); setState(j.list && j.list.length ? "ok" : "empty");
      } else {
        const c = cachedJSON<Intraday>(URL);
        if (c && c.j?.t && Date.now() - c.j.t <= 30 * 60 * 1000) { setData(c.j); setStale(true); setState(c.j.list?.length ? "ok" : "empty"); }
        else if (c) { setData(null); setStale(true); setState("stale"); }
        else setState("fail");
      }
    };
    load();
    const id = setInterval(load, 5 * 60 * 1000);
    return () => { alive = false; clearInterval(id); };
  }, []);

  return (
    <div className="card" style={{ borderColor: "rgba(255,180,84,.4)" }}>
      <h3>⚡ فرص أثناء الجلسة</h3>
      <p className="muted small">تعتمد على شموع دقيقة واحدة من DataCedar؛ ليست بث صفقات Tick ولا ضمانًا لسعر تنفيذ لحظي.</p>
      {state === "loading" && <p className="muted">⏳ جارٍ جلب مرشحي المضاربة من السيرفر…</p>}
      {state === "fail" && (
        <p className="muted">⚠️ تعذر جلب مرشحي المضاربة — لا توجد توصيات مؤكدة حاليًا.</p>
      )}
      {state === "stale" && (
        <p className="muted">⚠️ آخر بيانات المضاربة أقدم من 30 دقيقة؛ أخفيناها حتى لا تظهر كتوصيات صالحة للتنفيذ.</p>
      )}
      {state === "empty" && <p className="muted">{data?.eligible === false ? (data.reason || "تم إيقاف إشارات المضاربة حتى تتوفر شموع لحظية موثقة.") : "مفيش مرشح مضاربة قوي دلوقتي — الانتظار أحسن من الدخول القسري."}</p>}
      {state === "ok" && data && (
        <>
          <p className="muted small">المصدر: {data.src || "غير محدد"} · {data.dataType || "نوع البيانات غير محدد"}</p>
          <div className="row-between">
            <span />
            <span className="muted small" title={stale ? "نسخة محفوظة — السيرفر مش رد" : "حي من السيرفر"}>
              {stale ? "💾 " : "🛰️ "}{timeAgoAr(data.t)}
            </span>
          </div>
          {stale && <p className="muted small">⚠️ تعذر الاتصال بالسيرفر — دي آخر نسخة محفوظة ({timeAgoAr(data.t)})</p>}
          <div className="grid3">
            {data.list.map((x) => {
              const rr = ((x.target - x.p) / Math.max(x.p - x.stop, 0.001)).toFixed(1);
              return (
                <div key={x.s} className="card" style={{ margin: 0, background: "var(--card2)" }}>
                  <b>{x.s}</b> · {x.n}
                  <div className="metrics">
                    <div>آخر سعر: <b className="num">{x.p}</b></div>
                    <div style={{ color: "var(--green)" }}>زخم الجلسة: +{x.mom}%</div>
                    <div>الحجم التراكمي/متوسط نفس وقت الجلسة: ×{x.vmul}</div>
                    <div>VWAP: <span className="num">{x.vwap ?? "—"}</span> · اختراق أعلى أول 15 دقيقة: {x.openingRangeHigh ?? "—"}</div>
                    <div>قيمة التداول التراكمية: <span className="num">{x.currentTurnoverEgp?.toLocaleString("ar-EG") ?? "—"}</span> ج.م</div>
                    <div>🎯 هدف: {x.target}</div>
                    <div style={{ color: "var(--red)" }}>🛑 وقف: {x.stop}</div>
                  </div>
                  <span className="muted small">عائد/مخاطرة 1:{rr} · جلسة {x.d || "—"} · عمر آخر شمعة {x.barAgeMinutes ?? "—"} دقيقة {x.quoteTimestamp ? "· " + timeAgoAr(Date.parse(x.quoteTimestamp)) : ""}</span>
                </div>
              );
            })}
          </div>
        </>
      )}
      <p className="muted small" style={{ marginTop: 10 }}>
        ⚠️ عالية المخاطرة — قرار الدخول والخروج مسؤوليتك.
      </p>
    </div>
  );
}