"use client";

/* قائمة كل الأسهم — أسماء وقطاعات وأسعار مرجعية مع لقطة الريليه */

import { useEffect, useMemo, useState } from "react";
import { S } from "@/lib/names";
import { useShariaReferences } from "@/lib/useShariaReferences";
import { RAW, BRANCHES } from "@/lib/repo";
import { fetchJSON, timeAgoAr } from "@/lib/fetchJSON";

type Candle = { d?: string; o?: number; h?: number; l?: number; c: number; v?: number };
type Hist = { t?: number; stocks?: Record<string, Candle[]> };
type Live = { t?: number; src?: string; quotes: { ticker: string; source?: string; price?: number; quote_timestamp?: string | null; last_trade_time?: string | null; updated_at?: string | null; timestamp?: string | null; trade_date?: string | null }[] };

const NF = (v: number | null | undefined) => v == null ? "—" : new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(v);

export default function StocksAllCard() {
  const [q, setQ] = useState("");
  const [sector, setSector] = useState("all");
  const [shOnly, setShOnly] = useState(false);
  const [prices, setPrices] = useState<Record<string, { p: number | null; live: boolean }>>({});
  const [at, setAt] = useState(0);
  const [stale, setStale] = useState(false);
  const { shariaSet, boubyanSet, egx33Set } = useShariaReferences();

  const sectors = useMemo(() => [...new Set(S.map(x => x.s))], []);

  const load = async () => {
    const [hist, live] = await Promise.all([
      fetchJSON<Hist>(RAW(BRANCHES.hist, "hist.json"), 30000),
      fetchJSON<Live>(RAW(BRANCHES.live, "live.json"), 10000),
    ]);
    let h = hist;
    if (!h || !h.stocks) h = { stocks: {} };
    const freshLive = !!live?.t && Date.now() - live.t <= 30 * 60 * 1000;
    setStale(!freshLive);
    const P: Record<string, { p: number | null; live: boolean }> = {};
    const LQ: Record<string, number | undefined> = {};
    (freshLive ? (live?.quotes || []) : []).forEach(q2 => { if (q2.ticker && q2.price) LQ[q2.ticker] = q2.price });
    Object.keys(h.stocks || {}).forEach(sym => {
      const arr = (h.stocks || {})[sym] || [];
      const last = arr.length ? arr[arr.length - 1] : null;
      P[sym] = { p: (LQ[sym] != null ? LQ[sym] : (last ? last.c : null)), live: LQ[sym] != null };
    });
    setPrices(P); setAt(freshLive ? Math.max(...(live?.quotes || []).map(q2 => { const raw=q2.quote_timestamp||q2.last_trade_time||q2.updated_at||q2.timestamp||""; return /^\\d+$/.test(String(raw)) ? (+raw<1e12?+raw*1000:+raw) : (Date.parse(String(raw))||0); })) : (h.t || 0));
  };

  useEffect(() => { load(); }, []);

  const shown = useMemo(() => S.filter(x =>
    (!shOnly || shariaSet.has(x.t)) &&
    (sector === "all" || x.s === sector) &&
    (!q || x.t.includes(q) || x.n.indexOf(q) > -1)
  ), [q, sector, shOnly, shariaSet]);

  return (
    <div className="card">
      <div className="row-between">
        <h3>📋 قائمة كل الأسهم</h3>
        <span className="muted small">{at ? (stale ? "💾 " : "🛰️ ") + timeAgoAr(at) : ""}</span>
      </div>
      <div className="row" style={{ margin: "10px 0" }}>
        <input placeholder="🔍 ابحث بالاسم أو الرمز..." value={q} onChange={e => setQ(e.target.value)} style={{ flex: 1, minWidth: 160 }} />
        <select value={sector} onChange={e => setSector(e.target.value)}>
          <option value="all">كل القطاعات</option>
          {sectors.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <label className="small muted">
          <input type="checkbox" checked={shOnly} onChange={e => setShOnly(e.target.checked)} /> الموجودة في أحد المرجعين فقط
        </label>
        <button className="btn mini" onClick={load}>🔄</button>
      </div>
      <table>
        <thead><tr><th>الشركة</th><th>الرمز</th><th>القطاع</th><th>السعر</th><th>مرجع الشريعة</th></tr></thead>
        <tbody>
          {shown.length === 0 && <tr><td colSpan={5}><span className="muted small">لا نتائج مطابقة</span></td></tr>}
          {shown.map(x => (
            <tr key={x.t}>
              <td><b>{x.n}</b></td>
              <td className="num">{x.t}</td>
              <td className="muted small">{x.s}</td>
              <td className="num">{prices[x.t] ? NF(prices[x.t].p) : (x.p != null ? NF(x.p) + ' *' : "—")}</td>
              <td>{shariaSet.has(x.t) ? <span className="badge" style={{ background: "rgba(34,211,165,.14)", color: "var(--accent2)" }}>☪️ {[boubyanSet.has(x.t) ? "بويبيان" : "", egx33Set.has(x.t) ? "EGX33" : ""].filter(Boolean).join(" + ")}</span> : <span className="muted small">—</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small" style={{ marginTop: 8 }}>السعر المميز بعلامة * هو آخر إغلاق تاريخي. لقطة الريليه تُستخدم فقط إذا كان عمرها أقل من 30 دقيقة. عدد النتائج: {shown.length}</p>
    </div>
  );
}
