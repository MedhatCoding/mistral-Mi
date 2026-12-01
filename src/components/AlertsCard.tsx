"use client";

/* Price alerts require fresh session quotes only; never fall back to historical candles. */
import { useEffect, useState } from "react";
import { NAMES } from "@/lib/names";
import { RAW, BRANCHES } from "@/lib/repo";
import { fetchJSON } from "@/lib/fetchJSON";
import { isExpectedEgxTradeDate } from "@/lib/marketDate";

type Alert = { t: number; sym: string; dir: string; price: number; hit?: number; hitAt?: number; hitPrice?: number };
type Live = { t?: number; trade_date?: string; quotes?: { ticker: string; price?: number; trade_date?: string }[] };
const NF = (v: number | null | undefined) => v == null ? "—" : new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(v);
const alGet = (): Alert[] => { try { return JSON.parse(localStorage.getItem("egx_pricealerts") || "[]") } catch { return [] } };
const alSet = (a: Alert[]) => { try { localStorage.setItem("egx_pricealerts", JSON.stringify(a)) } catch {} };

export default function AlertsCard() {
  const [list, setList] = useState<Alert[]>([]);
  const [sym, setSym] = useState("COMI");
  const [dir, setDir] = useState("above");
  const [price, setPrice] = useState("");
  const [state, setState] = useState("");
  useEffect(() => { setList(alGet()); setState(typeof Notification !== "undefined" ? Notification.permission : "unavailable"); }, []);
  const add = () => {
    const p = +price;
    if (!sym || !p || p <= 0) return;
    const a = alGet();
    if (a.some(r => r.sym === sym && r.dir === dir && Math.abs(r.price - p) < 0.001 && !r.hit)) return;
    a.push({ t: Date.now(), sym, dir, price: p, hit: 0 }); alSet(a); setList(a); setPrice("");
    if (typeof Notification !== "undefined" && Notification.permission === "default") Notification.requestPermission().then(() => setState(Notification.permission)).catch(() => {});
  };
  const del = (t: number) => { const a = alGet().filter(x => x.t !== t); alSet(a); setList(a) };
  useEffect(() => {
    let busy = false;
    const tick = async () => {
      if (busy) return; busy = true;
      try {
        const a = alGet().filter(x => x.hit !== 1);
        if (!a.length) return;
        const live = await fetchJSON<Live>(RAW(BRANCHES.live, "live.json"), 10000);
        if (!live || !isExpectedEgxTradeDate(live.trade_date) || !live.t || Date.now() - live.t > 5 * 60 * 1000 || Date.now() - live.t < -60000) return;
        const P: Record<string, number> = {};
        (live.quotes || []).forEach(q => { if (q.ticker && Number.isFinite(q.price) && (q.price as number) > 0 && isExpectedEgxTradeDate(q.trade_date || live.trade_date)) P[q.ticker] = q.price as number; });
        let changed = false;
        a.forEach(r => {
          const cur = P[r.sym]; if (r.hit || cur == null) return;
          if (r.dir === "above" ? cur >= r.price : cur <= r.price) {
            r.hit = 1; r.hitAt = Date.now(); r.hitPrice = cur; changed = true;
            const msg = (NAMES[r.sym] || r.sym) + " بقى " + NF(cur) + " ج.م " + (r.dir === "above" ? "وصل أو علا عن" : "نزل عن") + " " + NF(r.price);
            if (typeof Notification !== "undefined" && Notification.permission === "granted") try { new Notification("🚨 mistral-Mi — تنبيه سعري", { body: msg, tag: "egx-alert-" + r.sym }) } catch {}
          }
        });
        if (changed) { alSet(a); setList(alGet()); }
      } finally { busy = false; }
    };
    tick(); const id = setInterval(tick, 60000); return () => clearInterval(id);
  }, []);
  return <div className="card">
    <div className="row-between"><h3>🚨 تنبيهات سعرية — إشعارات متصفح</h3><span className="muted small">{list.length ? "نشط: " + list.filter(r => !r.hit).length + " من " + list.length : ""}</span></div>
    <p className="small muted" style={{ lineHeight: 1.8, margin: "6px 0 10px" }}>حدد سعر هدف لأي سهم — التنبيه يعتمد فقط على أسعار جلسة حديثة موثوقة، ولا يعمل عند غياب البيانات. الفحص كل دقيقة والصفحة مفتوحة.{state !== "granted" && <b style={{ color: "var(--amber)" }}> اسمح بالإشعارات.</b>}</p>
    <div className="row" style={{ margin: "10px 0" }}><input placeholder="الرمز مثال COMI" value={sym} onChange={e => setSym(e.target.value.toUpperCase())} style={{ width: 120 }} /><select value={dir} onChange={e => setDir(e.target.value)}><option value="above">⬆️ يوصل أو يعلى عن</option><option value="below">⬇️ ينزل أو يقل عن</option></select><input placeholder="السعر (ج.م)" type="number" step="0.01" value={price} onChange={e => setPrice(e.target.value)} style={{ width: 130 }} /><button className="btn primary mini" onClick={add}>🚨 فعّل التنبيه</button></div>
    {list.length === 0 ? <p className="muted small">مفيش تنبيهات — حدد سهم وسعر فوق.</p> : <table><thead><tr><th>السهم</th><th>الشرط</th><th>السعر</th><th>الحالة</th><th></th></tr></thead><tbody>{list.map(r => <tr key={r.t}><td><b>{NAMES[r.sym] || r.sym}</b> <span className="muted small">{r.sym}</span></td><td className="small">{r.dir === "above" ? "⬆️ يعلى عن" : "⬇️ ينزل عن"}</td><td className="num">{NF(r.price)}</td><td>{r.hit ? <span className="badge" style={{ color: "var(--green)" }}>تم التنبيه ✅</span> : <span className="badge">برصد 🔔</span>}</td><td><button className="btn mini danger" onClick={() => del(r.t)}>🗑️</button></td></tr>)}</tbody></table>}
  </div>;
}
