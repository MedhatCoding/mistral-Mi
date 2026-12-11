"use client";

/* مؤشر EGX30 — لا يعرضه كحديث إلا بوجود توقيت مصدر وتاريخ جلسة صالحين */
import { useEffect, useState } from "react";
import { fetchJSON, cachedJSON, timeAgoAr } from "@/lib/fetchJSON";
import { RAW, BRANCHES } from "@/lib/repo";

type IdxData = {
  value?: number; change_percent?: number; open?: number; high?: number; low?: number;
  quote_timestamp?: string | null; trade_date?: string | null; source?: string | null;
};
type Live = { t: number; idx?: { data?: IdxData } };

const URL = RAW(BRANCHES.live, "live.json");

function validIndex(d?: IdxData | null) {
  if (!d || d.value == null || !d.quote_timestamp || !d.trade_date) return false;
  const raw = d.quote_timestamp;
  const ts = /^\d+$/.test(String(raw)) ? (+raw < 1e12 ? +raw * 1000 : +raw) : Date.parse(String(raw));
  const age = (Date.now() - ts) / 60000;
  const maxAge = d.source === "oanor" ? 30 : d.source === "mansa" ? 40 : 0;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
  const get = (k: string) => parts.find((p) => p.type === k)?.value;
  const minute = Number(get("hour")) * 60 + Number(get("minute"));
  const inSession = ["Sun", "Mon", "Tue", "Wed", "Thu"].includes(get("weekday") || "") && minute >= 600 && minute < 870;
  return inSession && !!maxAge && Number.isFinite(ts) && age >= -2 && age <= maxAge && String(d.trade_date).slice(0, 10) === today;
}

export default function Egx30Card() {
  const [idx, setIdx] = useState<IdxData | null>(null);
  const [t, setT] = useState<number>(0);
  const [stale, setStale] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const j = await fetchJSON<Live>(URL, 10000);
      if (!alive) return;
      const d = j?.idx?.data;
      if (validIndex(d)) {
        const raw = d!.quote_timestamp!;
        const ts = /^\d+$/.test(String(raw)) ? (+raw < 1e12 ? +raw * 1000 : +raw) : Date.parse(String(raw));
        setIdx(d!); setT(ts); setStale(false);
      } else {
        const cached = cachedJSON<Live>(URL);
        const cd = cached?.j?.idx?.data;
        if (validIndex(cd)) {
          const raw = cd!.quote_timestamp!;
          const ts = /^\d+$/.test(String(raw)) ? (+raw < 1e12 ? +raw * 1000 : +raw) : Date.parse(String(raw));
          setIdx(cd!); setT(ts); setStale(true);
        } else { setIdx(null); setStale(true); }
      }
    };
    load();
    const id = setInterval(load, 3 * 60 * 1000);
    return () => { alive = false; clearInterval(id); };
  }, []);

  if (!idx || idx.value == null) return <div className="card"><p className="muted small">⚠️ لا توجد بيانات مؤشر موثقة بتوقيت المصدر وتاريخ جلسة اليوم؛ أخفينا القراءة القديمة أو غير المؤكدة.</p></div>;

  const up = (idx.change_percent || 0) >= 0;
  return (
    <div className="card">
      <div className="row-between">
        <h3>📊 مؤشر EGX30</h3>
        <span className="muted small">{stale ? "💾 " : "📡 "}{timeAgoAr(t)} · {idx.source || "مصدر غير محدد"}</span>
      </div>
      {stale && <p className="muted small">⚠️ آخر نسخة محفوظة، وتوقيت المصدر ما زال ضمن حد الصلاحية.</p>}
      <div className="num" style={{ fontSize: 30, fontWeight: 700 }}>{idx.value.toLocaleString("ar-EG", { maximumFractionDigits: 1 })}</div>
      <div className="num" style={{ color: up ? "var(--green)" : "var(--red)", fontWeight: 600 }}>
        {up ? "▲" : "▼"} {Math.abs(idx.change_percent || 0).toFixed(2)}%
      </div>
      <div className="metrics muted small">
        <div>الافتتاح: <span className="num">{idx.open?.toLocaleString("ar-EG") || "—"}</span></div>
        <div>الأعلى: <span className="num" style={{ color: "var(--green)" }}>{idx.high?.toLocaleString("ar-EG") || "—"}</span> · الأدنى: <span className="num" style={{ color: "var(--red)" }}>{idx.low?.toLocaleString("ar-EG") || "—"}</span></div>
      </div>
    </div>
  );
}
