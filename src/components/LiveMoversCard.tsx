"use client";

/* 📡 كارت حركة السوق — من آخر لقطة أسعار موثوقة على فرع live */
import { useEffect, useState } from "react";
import { fetchJSON, cachedJSON, timeAgoAr } from "@/lib/fetchJSON";
import { RAW, BRANCHES } from "@/lib/repo";

type Quote = { ticker: string; source?: string; price?: number; change_percent?: number | null; volume?: number | null; trade_date?: string | null; quote_timestamp?: string | null; timestamp?: string | null; updated_at?: string | null; last_trade_time?: string | null; as_of?: string | null; datetime?: string | null; time?: string | number | null; timestamp_kind?: string; _quoteTs?: number };
type Live = { t: number; src?: string; quotes: Quote[] };

const URL = RAW(BRANCHES.live, "live.json");

export default function LiveMoversCard() {
  const [data, setData] = useState<Live | null>(null);
  const [stale, setStale] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const j = await fetchJSON<Live>(URL, 10000);
      if (!alive) return;
      const cairoToday = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
      const sessionParts = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
      const part = (k: string) => sessionParts.find((x) => x.type === k)?.value;
      const sessionMinute = Number(part("hour")) * 60 + Number(part("minute"));
      const inEgxSession = ["Sun", "Mon", "Tue", "Wed", "Thu"].includes(part("weekday") || "") && sessionMinute >= 600 && sessionMinute < 870;
      const validForToday = (quotes: Quote[], defaultSource?: string) => quotes.map((q) => {
        const rawTs = q.quote_timestamp || q.last_trade_time || q.as_of || q.updated_at || q.timestamp || q.datetime || q.time || "";
        const ts = /^\d+$/.test(String(rawTs)) ? (+rawTs < 1e12 ? +rawTs * 1000 : +rawTs) : Date.parse(String(rawTs));
        const age = (Date.now() - ts) / 60000;
        const source = (q.source || defaultSource || "").toLowerCase();
        const maxAge = source === "oanor" ? 30 : source === "mansa" ? 40 : 0;
        return { ...q, _quoteTs: ts, _valid: inEgxSession && !!maxAge && Number.isFinite(ts) && age >= -2 && age <= maxAge && (q.trade_date || "").slice(0, 10) === cairoToday };
      }).filter((q) => q._valid);
      const currentQuotes = validForToday(j?.quotes || [], j?.src);
      if (j && currentQuotes.length) {
        setData({ ...j, quotes: currentQuotes });
        setStale(false);
      } else {
        const cached = cachedJSON<Live>(URL);
        const cachedQuotes = validForToday(cached?.j?.quotes || [], cached?.j?.src);
        if (cached?.j && cachedQuotes.length) {
          setData({ ...cached.j, quotes: cachedQuotes });
          setStale(true);
        } else {
          setData(null);
          setStale(true);
        }
      }
    };
    load();
    const id = setInterval(load, 3 * 60 * 1000);
    return () => { alive = false; clearInterval(id); };
  }, []);

  if (!data) return <div className="card"><p className="muted small">⚠️ لا توجد لقطة أسعار موثقة أثناء جلسة EGX؛ أخفينا الأسعار خارج الجلسة أو القديمة.</p></div>;

  const q = (data.quotes || []).filter((x) => x.change_percent != null);
  const newestQuoteTs = q.reduce((best, x) => Math.max(best, x._quoteTs || 0), 0);
  const timestampLabel = q.some(x => x.timestamp_kind === "provider_snapshot") ? "تحديث المصدر" : "وقت السعر";
  const top = [...q].sort((a, b) => (b.change_percent || 0) - (a.change_percent || 0)).slice(0, 8);
  const flop = [...q].sort((a, b) => (a.change_percent || 0) - (b.change_percent || 0)).slice(0, 4);

  return (
    <div className="card">
      <div className="row-between">
        <h3>📡 حركة السوق — أكبر التحركات</h3>
        <span className="muted small" title={stale ? "نسخة محفوظة" : "لقطة مصدر دورية/متأخرة"}>{stale ? "💾 " : "📡 "}{newestQuoteTs ? timeAgoAr(newestQuoteTs) : "توقيت المصدر غير متاح"} · {timestampLabel} · {data.src || "مصدر غير محدد"} · {q.length} سهم</span>
      </div>
      {stale && <p className="muted small">⚠️ السيرفر مش رد — أسعار آخر لقطة محفوظة</p>}
      <div className="grid2">
        <div>
          <b style={{ color: "var(--green)" }}>🟢 الأعلى ارتفاعًا</b>
          {top.map((x) => (
            <div key={x.ticker} className="row-between">
              <span>{x.ticker} <span className="muted small">{x._quoteTs ? timeAgoAr(x._quoteTs) : ""}</span></span><span className="num" style={{ color: "var(--green)" }}>+{(x.change_percent || 0).toFixed(2)}%</span>
            </div>
          ))}
        </div>
        <div>
          <b style={{ color: "var(--red)" }}>🔴 الأعلى انخفاضًا</b>
          {flop.map((x) => (
            <div key={x.ticker} className="row-between">
              <span>{x.ticker} <span className="muted small">{x._quoteTs ? timeAgoAr(x._quoteTs) : ""}</span></span><span className="num" style={{ color: "var(--red)" }}>{(x.change_percent || 0).toFixed(2)}%</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}