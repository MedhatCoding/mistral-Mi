"use client";

/* سجل التوافق الشرعي: حالات الفحص، فحص مالي أولي، وحاسبات مرجعية غير معتمدة */

import { useEffect, useState } from "react";
import { analyze } from "@/lib/engine";
import { NAMES } from "@/lib/names";
import { SHARIA_CANDIDATES, SHARIA_REGISTRY, FUNDS_CATALOG } from "@/lib/shariaData";
import { screenFinancials, type ScreeningResult } from "@/lib/shariaScreening";
import { RAW, BRANCHES } from "@/lib/repo";
import { fetchJSON, timeAgoAr } from "@/lib/fetchJSON";
import { isExpectedEgxTradeDate } from "@/lib/marketDate";

type Candle = { d?: string; o?: number; h?: number; l?: number; c: number; v?: number };
type Hist = { stocks?: Record<string, Candle[]> };
type Quote = { ticker: string; price?: number; open?: number; high?: number; low?: number; volume?: number | null; trade_date?: string | null };
type Live = { t?: number; trade_date?: string; quotes: Quote[] };
type V = { sc: number; rec: string };
type DisclosureInbox = { collectedAt?: string; automationState?: string; financialDisclosureCount?: number; records?: Array<{ id: string; title?: string; url: string; companySymbols?: string[]; extractionStatus?: string; screeningStatus?: string }> };

const NF = (v: number | null | undefined) => v == null ? "—" : new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(v);
const PCT = (v: number | null | undefined) => v == null ? "—" : (v >= 0 ? "+" : "") + v.toFixed(2) + "%";

export default function ShariaSection() {
  const [rows, setRows] = useState<Record<string, { price: number; chg: number; verdict: V | null }>>({});
  const [at, setAt] = useState(0);
  const [stale, setStale] = useState(false);
  const [amount, setAmount] = useState("");
  const [rate, setRate] = useState("");
  const [tahrir, setTahrir] = useState("");
  const [marketCap, setMarketCap] = useState("");
  const [debt, setDebt] = useState("");
  const [interestAssets, setInterestAssets] = useState("");
  const [nonPermIncome, setNonPermIncome] = useState("");
  const [revenue, setRevenue] = useState("");
  const [prohibitedActivity, setProhibitedActivity] = useState("");
  const [screenResult, setScreenResult] = useState<ScreeningResult | null>(null);
  const [inbox, setInbox] = useState<DisclosureInbox | null>(null);

  const load = async () => {
    const [hist, live, inboxData] = await Promise.all([
      fetchJSON<Hist>(RAW(BRANCHES.hist, "hist.json"), 30000),
      fetchJSON<Live>(RAW(BRANCHES.live, "live.json"), 10000),
      fetchJSON<DisclosureInbox>(RAW(BRANCHES.sharia, "disclosures-inbox.json"), 30000),
    ]);
    setInbox(inboxData);
    const stocks = (hist && hist.stocks) || {};
    const LQ: Record<string, Quote> = {};
    const liveFresh = isExpectedEgxTradeDate(live?.trade_date);
    ((liveFresh && live && live.quotes) || []).forEach(q => { if (q.ticker && q.price && isExpectedEgxTradeDate(q.trade_date)) LQ[q.ticker] = q });
    const out: Record<string, { price: number; chg: number; verdict: V | null }> = {};
    Object.keys(stocks).forEach(sym => {
      if (!SHARIA_CANDIDATES.includes(sym)) return;
      const arr = (stocks[sym] || []).filter(c => c && c.c > 0);
      if (arr.length < 2) return;
      const last = arr[arr.length - 1];
      const prev = arr[arr.length - 2];
      const q = LQ[sym];
      let price = last.c, o = last.o != null ? last.o : last.c, hi = last.h != null ? last.h : last.c, lo = last.l != null ? last.l : last.c, vol = last.v || 0;
      if (q && q.price && q.trade_date !== (last.d || null)) {
        price = q.price;
        o = q.open != null ? q.open : price;
        hi = q.high != null ? q.high : Math.max(price, last.c);
        lo = q.low != null ? q.low : Math.min(price, last.c);
        vol = q.volume != null ? q.volume : 0;
      }
      const chg = prev.c ? ((price - prev.c) / prev.c) * 100 : 0;
      let v: V | null = null;
      try { v = analyze([...arr.slice(0, -1), { d: null, o, h: hi, l: lo, c: price, v: vol }]) } catch {}
      out[sym] = { price, chg, verdict: v ? { sc: v.sc, rec: v.rec } : null };
    });
    setRows(out); setAt(Date.now());
    setStale(!hist || !liveFresh);
  };

  useEffect(() => { load(); }, []);

  const runFinancialScreen = () => {
    const num = (v: string) => v.trim() === "" ? null : Number(v);
    setScreenResult(screenFinancials({
      marketCapitalization: num(marketCap),
      interestBearingDebt: num(debt),
      interestBearingDepositsAndInvestments: num(interestAssets),
      nonPermissibleIncome: num(nonPermIncome),
      totalRevenue: num(revenue),
      prohibitedCoreActivity: prohibitedActivity === "" ? null : prohibitedActivity === "yes",
    }));
  };

  const calcTahrir = () => {
    const a = +amount, r = +rate;
    if (!a || r < 0) { setTahrir("أدخل مبالغ صحيحة"); return }
    setTahrir("الناتج الحسابي حسب النسبة التي أدخلتها: " + NF(a * r / 100) + " ج.م. لا تعتبره مبلغًا واجبًا قبل التحقق من النسبة وطريقة التطهير مع جهة شرعية مختصة.");
  };

  return (
    <main style={{ maxWidth: 960, margin: "0 auto", padding: 16, display: "grid", gap: 14 }}>
      <div className="card">
        <div className="row-between">
          <h3>☪️ سجل فحص التوافق الشرعي — أسهم مرشحة للمراجعة</h3>
          <span className="muted small">{at ? (stale ? "💾 " : "🛰️ ") + timeAgoAr(at) : ""}</span>
        </div>
        {stale && <p className="warn-box">الأسعار المعروضة إغلاقات تاريخية؛ لم تصل أسعار مؤكدة لجلسة التداول المتوقعة. لا تعتمد عليها كأنها لحظية.</p>}
        <p className="small muted" style={{ lineHeight: 1.8, marginTop: 6 }}>
          هذا السجل يغطي 111 رمزًا موجودًا في قاعدة أسهم المشروع. الـ47 رمزًا في القائمة القديمة ما زالت غير موثقة، وباقي الرموز لم يُسجل لها فحص. لا يوجد سهم معتمد حاليًا في المحرك الشرعي.
        </p>
      </div>


      <div className="card">
        <div className="row-between">
          <h3>🤖 جمع الإفصاحات المالية تلقائيًا</h3>
          <span className="muted small">{inbox?.collectedAt ? timeAgoAr(Date.parse(inbox.collectedAt)) : "بانتظار أول تشغيل ناجح"}</span>
        </div>
        {inbox ? (
          <>
            <p className="small" style={{ lineHeight: 1.8 }}>
              تم اكتشاف {inbox.financialDisclosureCount ?? 0} إفصاحًا ماليًا من موقع البورصة الرسمي في آخر عملية جمع. حالة المصدر: {inbox.automationState === "discovery_only" ? "تم جمع الإفصاحات" : "المصدر لم يعرض بيانات قابلة للجمع"}.
            </p>
            {(inbox.records || []).slice(0, 8).map(item => (
              <p className="small" key={item.id}>
                <a href={item.url} target="_blank" rel="noreferrer">{item.title || "إفصاح البورصة #" + item.id}</a>
                {item.companySymbols?.length ? " — " + item.companySymbols.join(", ") : ""}
                <span className="muted"> · بانتظار استخراج البنود المالية</span>
              </p>
            ))}
          </>
        ) : (
          <p className="small muted" style={{ lineHeight: 1.8 }}>
            لم تُنشر نتيجة جمع الإفصاحات بعد. يعمل الجامع من GitHub Actions ويقرأ موقع EGX الرسمي؛ لن تُعرض بيانات غير متاحة على أنها مؤكدة.
          </p>
        )}
        <p className="small muted" style={{ lineHeight: 1.8 }}>
          هذه المرحلة تجمع الإفصاحات وروابط مستنداتها فقط. استخراج الأرقام وحساب نسب AAOIFI واعتماد أي سهم مراحل منفصلة؛ لا يوجد اعتماد آلي حتى اكتمالها.
        </p>
      </div>

      <div className="card">
        <h3>الأسهم التي تحتاج إلى فحص</h3>
        <table style={{ marginTop: 8 }}>
          <thead><tr><th>الشركة</th><th>الرمز</th><th>السعر</th><th>التغير</th><th>نسبة التطهير القديمة</th><th>التحليل الفني</th><th>حالة الفحص الشرعي</th></tr></thead>
          <tbody>
            {SHARIA_CANDIDATES.map(sym => {
              const w = rows[sym];
              return (
                <tr key={sym}>
                  <td><b>{NAMES[sym] || sym}</b></td>
                  <td className="num">{sym}</td>
                  <td className="num">{w ? NF(w.price) : "—"}</td>
                  <td className="num" style={{ color: w && w.chg >= 0 ? "var(--green)" : "var(--red)" }}>{w ? PCT(w.chg) : "—"}</td>
                  <td><span className="muted small">غير موثق</span></td>
                  <td>{w && w.verdict ? <span className="badge" style={{ color: w.verdict.sc >= 1.5 ? "var(--green)" : w.verdict.sc <= -1.5 ? "var(--red)" : "var(--amber)" }}>{w.verdict.rec}</span> : <span className="muted small">—</span>}</td>
                  <td><span className="badge" style={{ color: "var(--amber)" }}>{SHARIA_REGISTRY.find(x => x.symbol === sym)?.status === "pending_review" ? "تصنيف قديم — يحتاج مراجعة" : SHARIA_REGISTRY.find(x => x.symbol === sym)?.status === "insufficient_data" ? "بيانات غير مكتملة" : SHARIA_REGISTRY.find(x => x.symbol === sym)?.status === "approved" ? "معتمد بعد المراجعة" : SHARIA_REGISTRY.find(x => x.symbol === sym)?.status === "not_compliant" ? "غير متوافق" : "مختلف فيه"}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <button className="btn mini" style={{ marginTop: 10 }} onClick={load}>🔄 تحديث</button>
      </div>

      <div className="card">
        <h3>🧾 فحص مالي أولي (إدخال يدوي)</h3>
        <p className="muted small" style={{ lineHeight: 1.8 }}>أدخل الأرقام من القوائم المالية الموثقة. النسب الافتراضية 30% للديون و30% للأصول ذات العوائد و5% للدخل غير المتوافق هي حدود تشغيلية أولية قابلة للمراجعة، وليست وحدها فتوى أو اعتمادًا رسميًا لمعيار AAOIFI. هذا الفحص لا يثبت توافق الشركة دون فحص نشاطها ومراجعة مختص.</p>
        <div className="row" style={{ flexWrap: "wrap", margin: "10px 0" }}>
          <input aria-label="القيمة السوقية" placeholder="القيمة السوقية (ج.م)" type="number" value={marketCap} onChange={e => setMarketCap(e.target.value)} style={{ width: 180 }} />
          <input aria-label="الديون الربوية" placeholder="الديون ذات الفائدة" type="number" value={debt} onChange={e => setDebt(e.target.value)} style={{ width: 180 }} />
          <input aria-label="الودائع والاستثمارات الربوية" placeholder="الودائع/الاستثمارات ذات العائد" type="number" value={interestAssets} onChange={e => setInterestAssets(e.target.value)} style={{ width: 210 }} />
          <input aria-label="الدخل غير المتوافق" placeholder="الدخل غير المتوافق" type="number" value={nonPermIncome} onChange={e => setNonPermIncome(e.target.value)} style={{ width: 180 }} />
          <input aria-label="إجمالي الإيرادات" placeholder="إجمالي الإيرادات" type="number" value={revenue} onChange={e => setRevenue(e.target.value)} style={{ width: 180 }} />
          <select aria-label="النشاط الأساسي" value={prohibitedActivity} onChange={e => setProhibitedActivity(e.target.value)}>
            <option value="">حالة النشاط الأساسي غير محددة</option>
            <option value="no">لا يوجد نشاط محظور معروف</option>
            <option value="yes">يوجد نشاط محظور</option>
          </select>
          <button className="btn primary mini" onClick={runFinancialScreen}>افحص النسب</button>
        </div>
        {screenResult && (
          <div className="warn-box" style={{ lineHeight: 1.8 }}>
            <b>نتيجة الفحص الحسابي: {screenResult.status === "candidate_pass" ? "اجتاز الحدود الأولية فقط" : screenResult.status === "not_compliant" ? "إخفاق في فحص واحد أو أكثر" : "بيانات غير مكتملة"}</b>
            <p>{screenResult.note}</p>
            <p>الديون / القيمة السوقية: {screenResult.ratios.debtToMarketCap == null ? "غير متاح" : PCT(screenResult.ratios.debtToMarketCap * 100)}</p>
            <p>الأصول ذات العائد / القيمة السوقية: {screenResult.ratios.interestAssetsToMarketCap == null ? "غير متاح" : PCT(screenResult.ratios.interestAssetsToMarketCap * 100)}</p>
            <p>الدخل غير المتوافق / الإيرادات: {screenResult.ratios.nonPermissibleIncomeToRevenue == null ? "غير متاح" : PCT(screenResult.ratios.nonPermissibleIncomeToRevenue * 100)}</p>
            {screenResult.missingFields.length > 0 && <p>البيانات الناقصة: {screenResult.missingFields.join("، ")}</p>}
            {screenResult.failedChecks.length > 0 && <p>الإخفاقات: {screenResult.failedChecks.join("، ")}</p>}
            <b>حتى نتيجة الاجتياز لا تُحوّل الشركة إلى «متوافقة» تلقائيًا؛ يلزم توثيق المصدر والفترة وفحص النشاط ومراجعة شرعية.</b>
          </div>
        )}
      </div>

      <div className="card">
        <h3>🧮 حاسبة تطهير تقديرية</h3>
        <p className="muted small">النسب القديمة المعروضة لا تحمل داخل المشروع توثيقًا للفترة أو المصدر؛ لا تستخدمها كحكم شرعي أو قيمة واجبة قبل مراجعتها.</p>
        <div className="row" style={{ margin: "10px 0" }}>
          <input placeholder="قيمة المحفظة (ج.م)" type="number" value={amount} onChange={e => setAmount(e.target.value)} style={{ width: 180 }} />
          <input placeholder="نسبة التطهير %" type="number" step="0.01" value={rate} onChange={e => setRate(e.target.value)} style={{ width: 140 }} />
          <button className="btn primary mini" onClick={calcTahrir}>احسب</button>
        </div>
        {tahrir && <p className="small" style={{ color: "var(--accent2)" }}>{tahrir}</p>}
      </div>

      <div className="card">
        <h3>🕋 كتالوج صناديق يحتاج إلى تحقق مستقل</h3>
        <p className="muted small">وجود الصندوق في هذا الكتالوج لا يمثل اعتمادًا شرعيًا حديثًا أو تحققًا من أحدث نشرة اكتتاب.</p>
        <table style={{ marginTop: 8 }}>
          <thead><tr><th>الصندوق</th><th>النوع</th><th>آخر NAV مرجعي</th><th>حالة التحقق</th></tr></thead>
          <tbody>
            {FUNDS_CATALOG.map(f => (
              <tr key={f.name}>
                <td><b>{f.name}</b></td>
                <td>{f.type}</td>
                <td className="num">{f.nav != null ? NF(f.nav) : "—"}</td>
                <td><span className="badge" style={{ color: "var(--amber)" }}>غير موثق حاليًا</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="muted small" style={{ textAlign: "center" }}>
        <a href="/stocks">📋 كل الأسهم</a> · <a href="/modern">التوصيات</a> · <a href="/">التطبيق الكامل</a>
      </p>
    </main>
  );
}
