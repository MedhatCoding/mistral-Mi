"use client";

/* قسم الشريعة الكامل: جدول أسهم الشريعة بقرارات المحرك + نسب التطهير + حاسبة التطهير + صناديق الشريعة */

import { useEffect, useState } from "react";
import { analyze, SHARIA } from "@/lib/engine";
import { NAMES } from "@/lib/names";
import { PURIFY, FUNDS_CATALOG } from "@/lib/shariaData";
import { RAW, BRANCHES } from "@/lib/repo";
import { fetchJSON, timeAgoAr } from "@/lib/fetchJSON";

type Candle = { d?: string; o?: number; h?: number; l?: number; c: number; v?: number };
type Hist = { stocks?: Record<string, Candle[]> };
type Quote = { ticker: string; price?: number; open?: number; high?: number; low?: number; volume?: number | null; trade_date?: string | null };
type Live = { quotes: Quote[] };
type V = { sc: number; rec: string };
type OfficialConstituent = { isin: string; ticker: string; reutersCode: string; companyName: string; egxShariahFlag: string };
type OfficialIndexSnapshot = { schemaVersion: number; source: string; apiSource: string; collectedAt: string; distinctIsinCount: number; securityCount: number; membershipOnly: boolean; isFatwa: boolean; automaticShariahApprovalEnabled: boolean; pageEvidence: { visibleDomRowsVerified: number; domRowsAreSubsetOfApi: boolean }; constituents: OfficialConstituent[]; outsideIndexStatus: string };
type RatioRow = { ticker: string | null; assessmentStatus: string; ratios: Record<string, { value: number; limit: number; passesNumericThreshold: boolean }>; businessActivity: { status: string }; limitations: string[] };
type RatioSnapshot = { schemaVersion: number; generatedAt: string | null; recordsProcessed: number; records: RatioRow[]; thresholds: Record<string, number>; automaticShariahApprovalEnabled: false; fatwaIssued: false };
type ReviewQueueSnapshot = { schemaVersion: number; generatedAt: string | null; candidateCount: number; pendingHumanReviewCount: number; financialDisclosureCount: number; pdfAttachmentCount: number; pdfUnavailableCount: number; ocrRequiredCount: number; downloadErrorCounts: Record<string, number>; items: unknown[]; automaticShariahApprovalEnabled: false };
type StockUniverseSnapshot = { schemaVersion: number; collectedAt: string | null; stockCount: number; uniqueIsinCount: number; egx33SecurityMatches: number; outsideEGX33Count: number; stocks: { ticker?: string; companyName?: string; isin?: string; isEGX33Member?: boolean; marketCapitalizationFresh: boolean }[]; automaticShariahApprovalEnabled: false };
type BoubyanEntry = { number: number; ticker: string; operatesAccordingToShariahProvisions: boolean; newEntrant: boolean; egxListingStatus?: string; egxIsin?: string | null; egxCompanyName?: string | null; isEGX33Member?: boolean };
type BoubyanSnapshot = { schemaVersion: number; source: string; sourceUrl: string; issueDate: string; period: string; totalCompanies: number; entries: BoubyanEntry[]; automaticShariahApprovalEnabled?: false };
type CombinedStock = { identity: string; isin?: string | null; ticker?: string | null; companyName?: string | null; egxListed: boolean; boubyanListed: boolean; egx33Member: boolean; referenceStatus: string; requiresIdentityReview: boolean };
type CombinedSnapshot = { schemaVersion: number; generatedAt: string; counts: { totalUniqueSecurities: number; egxListed: number; boubyanListed: number; egx33Members: number; inBothSources: number; boubyanOnly: number; egx33Only: number; unmatchedSourceIdentities: number }; changeDetection: { baselineAvailable: boolean; changes: { boubyan: { added: string[]; removed: string[] }; egx33: { added: string[]; removed: string[] }; egx_market: { added: string[]; removed: string[] }; newly_in_combined_reference: string[]; no_longer_in_combined_reference: string[] } }; classificationPolicy: { automaticShariahApprovalEnabled: boolean }; stocks: CombinedStock[] };


const NF = (v: number | null | undefined) => v == null ? "—" : new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(v);
const PCT = (v: number | null | undefined) => v == null ? "—" : (v >= 0 ? "+" : "") + v.toFixed(2) + "%";

export default function ShariaSection() {
  const [rows, setRows] = useState<Record<string, { price: number; chg: number; verdict: V | null }>>({});
  const [at, setAt] = useState(0);
  const [stale, setStale] = useState(false);
  const [amount, setAmount] = useState("");
  const [rate, setRate] = useState("");
  const [tahrir, setTahrir] = useState("");
  const [officialIndex, setOfficialIndex] = useState<OfficialIndexSnapshot | null>(null);
  const [officialIndexError, setOfficialIndexError] = useState(false);
  const [ratioSnapshot, setRatioSnapshot] = useState<RatioSnapshot | null>(null);
  const [ratioSnapshotError, setRatioSnapshotError] = useState(false);
  const [reviewQueue, setReviewQueue] = useState<ReviewQueueSnapshot | null>(null);
  const [stockUniverse, setStockUniverse] = useState<StockUniverseSnapshot | null>(null);
  const [boubyan, setBoubyan] = useState<BoubyanSnapshot | null>(null);
  const [boubyanError, setBoubyanError] = useState(false);
  const [boubyanQuery, setBoubyanQuery] = useState("");
  const [combinedUniverse, setCombinedUniverse] = useState<CombinedSnapshot | null>(null);
  const [combinedQuery, setCombinedQuery] = useState("");

  const load = async () => {
    const [hist, live] = await Promise.all([
      fetchJSON<Hist>(RAW(BRANCHES.hist, "hist.json"), 30000),
      fetchJSON<Live>(RAW(BRANCHES.live, "live.json"), 10000),
    ]);
    const stocks = (hist && hist.stocks) || {};
    const LQ: Record<string, Quote> = {};
    ((live && live.quotes) || []).forEach(q => { if (q.ticker && q.price) LQ[q.ticker] = q });
    const out: Record<string, { price: number; chg: number; verdict: V | null }> = {};
    Object.keys(stocks).forEach(sym => {
      if (!SHARIA.includes(sym)) return;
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
    setStale(!hist);
  };

  useEffect(() => {
    load();
    fetch("/data/egx33-constituents.json", { cache: "no-store" })
      .then(r => { if (!r.ok) throw new Error("not synced"); return r.json(); })
      .then((data: OfficialIndexSnapshot) => {
        if (data.schemaVersion !== 2 || !Array.isArray(data.constituents) || data.securityCount !== data.constituents.length || data.distinctIsinCount !== data.constituents.length || data.automaticShariahApprovalEnabled !== false || data.isFatwa !== false) throw new Error("invalid snapshot");
        setOfficialIndex(data);
      })
      .catch(() => setOfficialIndexError(true));
    fetch("/data/sharia-screening-results.json", { cache: "no-store" })
      .then(r => { if (!r.ok) throw new Error("not published"); return r.json(); })
      .then((data: RatioSnapshot) => {
        if (data.schemaVersion !== 1 || !Array.isArray(data.records) || data.automaticShariahApprovalEnabled !== false || data.fatwaIssued !== false) throw new Error("invalid ratio snapshot");
        setRatioSnapshot(data);
      })
      .catch(() => setRatioSnapshotError(true));
    fetch("/data/sharia-review-queue.json", { cache: "no-store" })
      .then(r => { if (!r.ok) throw new Error("not published"); return r.json(); })
      .then((data: ReviewQueueSnapshot) => {
        if (data.schemaVersion !== 1 || !Array.isArray(data.items) || data.automaticShariahApprovalEnabled !== false) throw new Error("invalid review queue");
        setReviewQueue(data);
      })
      .catch(() => setReviewQueue(null));
    fetch("/data/egx-listed-stocks.json", { cache: "no-store" })
      .then(r => { if (!r.ok) throw new Error("not published"); return r.json(); })
      .then((data: StockUniverseSnapshot) => {
        if (data.schemaVersion !== 1 || !Array.isArray(data.stocks) || data.automaticShariahApprovalEnabled !== false) throw new Error("invalid stock universe");
        setStockUniverse(data);
      })
      .catch(() => setStockUniverse(null));
    fetch("/data/egx-sharia-universe.json", { cache: "no-store" })
      .then(r => { if (!r.ok) throw new Error("not published"); return r.json(); })
      .then((data: CombinedSnapshot) => {
        if (data.schemaVersion !== 1 || !Array.isArray(data.stocks) || data.counts.totalUniqueSecurities !== data.stocks.length || data.classificationPolicy?.automaticShariahApprovalEnabled !== false) throw new Error("invalid combined universe");
        setCombinedUniverse(data);
      })
      .catch(() => setCombinedUniverse(null));
    fetch("/data/boubyan-sharia-universe.json", { cache: "no-store" })
      .then(r => { if (!r.ok) throw new Error("not published"); return r.json(); })
      .then((data: BoubyanSnapshot) => {
        const validSource = typeof data.sourceUrl === "string" && new URL(data.sourceUrl).hostname.endsWith("boubyancapital.com");
        if (data.schemaVersion !== 1 || !Array.isArray(data.entries) || data.totalCompanies !== data.entries.length || data.totalCompanies < 80 || !validSource) throw new Error("invalid Boubyan snapshot");
        setBoubyan(data);
      })
      .catch(() => setBoubyanError(true));
  }, []);

  const combinedCandidates = (combinedUniverse?.stocks || []).filter(item => item.boubyanListed || item.egx33Member);
  const filteredCombined = combinedCandidates.filter(item => {
    const q = combinedQuery.trim().toUpperCase();
    return !q || String(item.ticker || "").includes(q) || String(item.companyName || "").toUpperCase().includes(q) || String(item.isin || "").includes(q);
  });

  const formatChangedIdentities = (identities: string[]) => identities.map(identity => {
    const match = combinedUniverse?.stocks.find(stock => stock.identity === identity);
    return match?.ticker || identity;
  }).join("، ");

  const filteredBoubyan = (boubyan?.entries || []).filter(item => {
    const q = boubyanQuery.trim().toUpperCase();
    if (!q) return true;
    const match = stockUniverse?.stocks.find(stock => stock.ticker === item.ticker);
    return item.ticker.includes(q) || String(match?.companyName || "").toUpperCase().includes(q);
  });

  const calcTahrir = () => {
    const a = +amount, r = +rate;
    if (!a || r < 0) { setTahrir("أدخل مبالغ صحيحة"); return }
    setTahrir("مبلغ التطهير الواجب إخراجه: " + NF(a * r / 100) + " ج.م — أخرجه للصدقات بنية التخلص من المال الحرام.");
  };

  return (
    <main style={{ maxWidth: 960, margin: "0 auto", padding: 16, display: "grid", gap: 14 }}>
      <div className="card">
        <div className="row-between">
          <h3>☪️ قسم الشريعة — EGX33 + المتوافق خارج المؤشر</h3>
          <span className="muted small">{at ? (stale ? "💾 " : "🛰️ ") + timeAgoAr(at) : ""}</span>
        </div>
        <p className="small muted" style={{ lineHeight: 1.8, marginTop: 6 }}>
          عضوية EGX33 تُعرض من ملف البورصة الرسمي عند نجاح المزامنة. السهم خارج المؤشر لا يُصنّف تلقائيًا بأنه غير متوافق؛ حالته هنا «لم يُقيّم بواسطة المؤشر».
        </p>
      </div>

      <div className="card">
        <div className="row-between">
          <h3>مكونات EGX33 الرسمية — البورصة المصرية</h3>
          <span className="muted small">{officialIndex ? new Date(officialIndex.collectedAt).toLocaleString("ar-EG") : "بانتظار المزامنة"}</span>
        </div>
        {officialIndex ? <>
          <p className="small muted">سجلات الأوراق المالية: {officialIndex.securityCount} · أرقام ISIN المختلفة: {officialIndex.distinctIsinCount} · المصدر: EGX</p>
          <p className="small muted">تم التحقق من {officialIndex.securityCount} سجلًا في استجابة API، ومطابقة {officialIndex.pageEvidence.visibleDomRowsVerified} صفًا ظاهرًا مع جدول البورصة.</p>
          <table style={{ marginTop: 8 }}>
            <thead><tr><th>الشركة</th><th>الرمز</th><th>ISIN</th></tr></thead>
            <tbody>{officialIndex.constituents.map(item => <tr key={item.isin + item.ticker}>
              <td><b>{item.companyName}</b></td><td className="num">{item.ticker}</td><td className="num">{item.isin}</td>
            </tr>)}</tbody>
          </table>
          <p className="muted small" style={{ marginTop: 8 }}>هذه عضوية وعلامة المصدر الرسمي لدى EGX فقط؛ ليست فتوى مستقلة أو فحصًا للنسب المالية أو توصية شراء أو بيع.</p>
          <a className="small" href={officialIndex.source} target="_blank" rel="noreferrer">فتح صفحة المكونات الرسمية في البورصة</a>
        </> : <p className="small muted">{officialIndexError ? "لم تُنشر لقطة موثقة بعد. لن نعرض قائمة ثابتة على أنها القائمة الحالية." : "جارٍ تحميل القائمة الرسمية..."}</p>}
        <p className="small muted" style={{ marginTop: 8 }}>الأسهم خارج EGX33: غير مُقيّمة بواسطة هذا المؤشر؛ يلزم فحص مستقل قبل أي تصنيف.</p>
      </div>

      <div className="card">
        <h3>قاعدة جميع الأسهم المقيدة في البورصة المصرية</h3>
        {stockUniverse ? <>
          <div className="grid grid-3">
            <div><strong className="num">{NF(stockUniverse.stockCount)}</strong><div className="small muted">إجمالي الأسهم المقيدة</div></div>
            <div><strong className="num">{NF(stockUniverse.egx33SecurityMatches)}</strong><div className="small muted">أوراق مالية ضمن EGX33</div></div>
            <div><strong className="num">{NF(stockUniverse.outsideEGX33Count)}</strong><div className="small muted">خارج EGX33 — غير مُقيّمة بالمؤشر</div></div>
          </div>
          <p className="small muted">بيانات القيمة السوقية حديثة وفق تاريخ آخر تداول لعدد {NF(stockUniverse.stocks.filter(x => x.marketCapitalizationFresh).length)} سهمًا. آخر مزامنة: {stockUniverse.collectedAt ? new Date(stockUniverse.collectedAt).toLocaleString("ar-EG") : "بانتظار المزامنة"}.</p>
        </> : <p className="small muted">لم تُنشر قاعدة الأسهم الرسمية بعد.</p>}
        <p className="small muted">الخروج من EGX33 لا يعني عدم التوافق الشرعي. هذه قائمة قيد وأرقام سوقية فقط، وليست تصنيفًا شرعيًا. <a href="/data/egx-listed-stocks.json" target="_blank" rel="noreferrer">فتح قاعدة الأسهم كاملة</a></p>
      </div>

      <div className="card">
        <div className="row-between">
          <h3>القائمة الموحدة: بويبيان + EGX33</h3>
          <span className="muted small">{combinedUniverse ? new Date(combinedUniverse.generatedAt).toLocaleString("ar-EG") : "بانتظار المزامنة"}</span>
        </div>
        {combinedUniverse ? <>
          <p className="small muted" style={{ lineHeight: 1.8 }}>قائمة موحدة لاكتشاف الأسهم ومتابعة عضوية كل مصدر بصورة مستقلة. عضوية EGX33 ليست بديلًا عن قائمة بويبيان، والخروج من أي قائمة ليس حكمًا شرعيًا نهائيًا.</p>
          <div className="grid grid-3">
            <div><strong className="num">{NF(combinedUniverse.counts.boubyanListed)}</strong><div className="small muted">قائمة بويبيان</div></div>
            <div><strong className="num">{NF(combinedUniverse.counts.egx33Members)}</strong><div className="small muted">مكونات EGX33</div></div>
            <div><strong className="num">{NF(combinedUniverse.counts.inBothSources)}</strong><div className="small muted">مشتركة بين المصدرين</div></div>
          </div>
          <p className="small muted">بويبيان فقط: {NF(combinedUniverse.counts.boubyanOnly)} · EGX33 فقط: {NF(combinedUniverse.counts.egx33Only)} · هويات تحتاج مراجعة: {NF(combinedUniverse.counts.unmatchedSourceIdentities)}</p>
          <div className="row" style={{ margin: "10px 0" }}>
            <input placeholder="ابحث بالاسم أو الرمز أو ISIN" value={combinedQuery} onChange={e => setCombinedQuery(e.target.value)} style={{ width: "min(100%, 320px)" }} />
            <span className="small muted">{filteredCombined.length} من {combinedCandidates.length}</span>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table style={{ marginTop: 8 }}>
              <thead><tr><th>الشركة</th><th>الرمز</th><th>المصدر</th><th>ISIN</th></tr></thead>
              <tbody>{filteredCombined.map(item => <tr key={item.identity}>
                <td><b>{item.companyName || item.ticker || "—"}</b></td>
                <td className="num">{item.ticker || "—"}</td>
                <td>{item.referenceStatus === "both_sources" ? "بويبيان + EGX33" : item.referenceStatus === "boubyan_only" ? "بويبيان فقط" : "EGX33 فقط"}</td>
                <td className="num">{item.isin || "مطلوب مراجعة"}</td>
              </tr>)}</tbody>
            </table>
          </div>
          <div style={{ marginTop: 10, padding: 10, border: "1px solid var(--border)", borderRadius: 10 }}>
            <b>تقرير التغييرات منذ آخر لقطة</b>
            {combinedUniverse.changeDetection.baselineAvailable ? <>
              <p className="small muted">بويبيان: +{combinedUniverse.changeDetection.changes.boubyan.added.length} / -{combinedUniverse.changeDetection.changes.boubyan.removed.length} · EGX33: +{combinedUniverse.changeDetection.changes.egx33.added.length} / -{combinedUniverse.changeDetection.changes.egx33.removed.length}</p>
              <p className="small muted">القائمة الموحدة: +{combinedUniverse.changeDetection.changes.newly_in_combined_reference.length} / -{combinedUniverse.changeDetection.changes.no_longer_in_combined_reference.length}</p>
              {(combinedUniverse.changeDetection.changes.boubyan.added.length > 0 || combinedUniverse.changeDetection.changes.boubyan.removed.length > 0) && <p className="small muted">تغييرات بويبيان — إضافة: {formatChangedIdentities(combinedUniverse.changeDetection.changes.boubyan.added)} · استبعاد: {formatChangedIdentities(combinedUniverse.changeDetection.changes.boubyan.removed)}</p>}
              {(combinedUniverse.changeDetection.changes.egx33.added.length > 0 || combinedUniverse.changeDetection.changes.egx33.removed.length > 0) && <p className="small muted">تغييرات EGX33 — إضافة: {formatChangedIdentities(combinedUniverse.changeDetection.changes.egx33.added)} · استبعاد: {formatChangedIdentities(combinedUniverse.changeDetection.changes.egx33.removed)}</p>}
            </> : <p className="small muted">أول لقطة؛ ستبدأ المقارنة من التحديث التالي.</p>}
          </div>
          <a className="small" href="/data/egx-sharia-universe.json" target="_blank" rel="noreferrer">فتح ملف القائمة الموحدة وسجل التغييرات</a>
        </> : <p className="small muted">ملف القائمة الموحدة لم يُنشر بعد.</p>}
      </div>

      <div className="card">
        <div className="row-between">
          <h3>قائمة بويبيان كابيتال للأسهم المتوافقة مع الشريعة</h3>
          <span className="muted small">{boubyan ? `${boubyan.totalCompanies} رمزًا · ${boubyan.period} · ${boubyan.issueDate}` : "بانتظار المزامنة"}</span>
        </div>
        <p className="small muted" style={{ lineHeight: 1.8, marginTop: 6 }}>
          مرجع ربع سنوي معتمد من الهيئة الشرعية لبويبيان كابيتال، ويشمل أسهمًا خارج EGX33. وجود السهم هنا يعني أنه مدرج في قائمة المصدر لهذا الإصدار، وليس اعتمادًا دائمًا أو فتوى صادرة عن التطبيق.
        </p>
        <p className="small muted">▶ علامة الشركات التي تعمل وفق أحكام الشريعة حسب مفتاح المصدر · 🟩 دخول جديد في هذا الإصدار.</p>
        {boubyan ? <>
          <div className="row" style={{ margin: "10px 0" }}>
            <input placeholder="ابحث باسم الشركة أو الرمز" value={boubyanQuery} onChange={e => setBoubyanQuery(e.target.value)} style={{ width: "min(100%, 320px)" }} />
            <span className="small muted">{filteredBoubyan.length} من {boubyan.totalCompanies}</span>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table style={{ marginTop: 8 }}>
              <thead><tr><th>الشركة</th><th>الرمز</th><th>علاقتها بـ EGX33</th><th>ملاحظة المصدر</th></tr></thead>
              <tbody>{filteredBoubyan.map(item => {
                const match = stockUniverse?.stocks.find(stock => stock.ticker === item.ticker);
                const name = match?.companyName || item.egxCompanyName || item.ticker;
                const indexStatus = !stockUniverse ? "بانتظار المطابقة" : match ? (match.isEGX33Member ? "ضمن EGX33" : "خارج EGX33") : "غير مطابق مع EGX — يحتاج مراجعة";
                return <tr key={item.ticker}>
                  <td><b>{name}</b></td>
                  <td className="num">{item.ticker}</td>
                  <td>{indexStatus}</td>
                  <td>{item.operatesAccordingToShariahProvisions ? "▶ تعمل وفق أحكام الشريعة" : item.newEntrant ? "🟩 دخول جديد" : "ضمن القائمة"}</td>
                </tr>;
              })}</tbody>
            </table>
          </div>
          <p className="small muted" style={{ marginTop: 8 }}>
            تمت مطابقة {boubyan.entries.filter(item => stockUniverse?.stocks.some(stock => stock.ticker === item.ticker)).length} من {boubyan.totalCompanies} رمزًا مع قاعدة EGX الحالية. الأسهم غير المطابقة لا تُحذف ولا تُصنّف تلقائيًا؛ تُحال للمراجعة.
          </p>
          <a className="small" href={boubyan.sourceUrl} target="_blank" rel="noreferrer">فتح ملف بويبيان الأصلي</a>
        </> : <p className="small muted">{boubyanError ? "ملف قائمة بويبيان غير متاح أو لم يجتز التحقق؛ لم نعرض قائمة تخمينية." : "جارٍ تحميل القائمة..."}</p>}
      </div>

      <div className="card">
        <div className="row-between">
          <h3>فحص النسب المالية — معيار AAOIFI 21</h3>
          <span className="muted small">{ratioSnapshot?.generatedAt ? new Date(ratioSnapshot.generatedAt).toLocaleString("ar-EG") : "لا توجد نتائج موثقة بعد"}</span>
        </div>
        {ratioSnapshot ? <>
          <p className="small muted">السجلات التي جرى تقييمها: {ratioSnapshot.recordsProcessed} · موافقة شرعية آلية: متوقفة دائمًا.</p>
          <p className="small muted">الحدود المرجعية: الديون ذات الفائدة ≤ 30% من القيمة السوقية، والودائع ذات العائد ≤ 30%، والدخل غير المتوافق ≤ 5% من إجمالي الدخل.</p>
          {ratioSnapshot.records.length ? <table style={{ marginTop: 8 }}>
            <thead><tr><th>الرمز</th><th>الديون %</th><th>الودائع %</th><th>الدخل غير المتوافق %</th><th>حالة الفحص</th></tr></thead>
            <tbody>{ratioSnapshot.records.map((item, idx) => <tr key={(item.ticker || "unknown") + idx}>
              <td className="num">{item.ticker || "—"}</td>
              <td className="num">{item.ratios.interestBearingDebtPctOfMarketCap ? NF(item.ratios.interestBearingDebtPctOfMarketCap.value) : "—"}</td>
              <td className="num">{item.ratios.interestTakingDepositsPctOfMarketCap ? NF(item.ratios.interestTakingDepositsPctOfMarketCap.value) : "—"}</td>
              <td className="num">{item.ratios.prohibitedIncomePctOfTotalIncome ? NF(item.ratios.prohibitedIncomePctOfTotalIncome.value) : "—"}</td>
              <td>{item.assessmentStatus === "screen_failed" ? "لم يجتز الفحص" : item.assessmentStatus === "screen_passes_numeric_and_documented_activity_review" ? "اجتاز النسب — يحتاج مراجعة شرعية" : "بيانات غير مكتملة"}</td>
            </tr>)}</tbody>
          </table> : <p className="small muted">لم تُسجل بعد قيم مالية موثقة ومراجعة لأي شركة. لا توجد حاليًا نتيجة توافق مالي يمكن اعتمادها.</p>}
        </> : <p className="small muted">{ratioSnapshotError ? "لم تُنشر لقطة فحص موثقة بعد." : "جارٍ تحميل نتائج الفحص..."}</p>}
        <p className="small muted" style={{ marginTop: 8 }}>إفصاحات مالية مجمعة: {reviewQueue ? reviewQueue.financialDisclosureCount : "—"} · ملفات PDF غير متاحة حاليًا: {reviewQueue ? reviewQueue.pdfUnavailableCount : "—"} · بنود مرشحة للمراجعة: {reviewQueue ? reviewQueue.pendingHumanReviewCount : "—"} · <a href="/data/sharia-review-queue.json" target="_blank" rel="noreferrer">فتح قائمة أدلة المراجعة</a></p>
        <p className="small muted">كل نسبة مرتبطة بمصدر وصفحة ودليل تمت مراجعته. اجتياز النسب لا يساوي فتوى أو اعتمادًا شرعيًا نهائيًا. <a href="/data/sharia-screening-policy.json" target="_blank" rel="noreferrer">منهجية الفحص</a></p>
      </div>

      <div className="card">
        <h3>أصول الشريعة وقرارات المحرك (السجل التاريخي الحالي)</h3>
        <p className="small muted">هذا الجدول مبني على بيانات المحرك الموجودة حاليًا، وليس بديلًا عن قائمة عضوية EGX33 الرسمية أعلاه.</p>
        <table style={{ marginTop: 8 }}>
          <thead><tr><th>الشركة</th><th>الرمز</th><th>السعر</th><th>التغير</th><th>التطهير</th><th>قرار المحرك</th></tr></thead>
          <tbody>
            {SHARIA.map(sym => {
              const w = rows[sym];
              const pur = PURIFY[sym];
              return (
                <tr key={sym}>
                  <td><b>{NAMES[sym] || sym}</b></td>
                  <td className="num">{sym}</td>
                  <td className="num">{w ? NF(w.price) : "—"}</td>
                  <td className="num" style={{ color: w && w.chg >= 0 ? "var(--green)" : "var(--red)" }}>{w ? PCT(w.chg) : "—"}</td>
                  <td>{pur != null ? pur + "%" : <span className="muted small">راجع قوائمك</span>}</td>
                  <td>{w && w.verdict ? <span className="badge" style={{ color: w.verdict.sc >= 1.5 ? "var(--green)" : w.verdict.sc <= -1.5 ? "var(--red)" : "var(--amber)" }}>{w.verdict.rec}</span> : <span className="muted small">—</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <button className="btn mini" style={{ marginTop: 10 }} onClick={load}>🔄 تحديث</button>
      </div>

      <div className="card">
        <h3>🧮 حاسبة تطهير رأس المال</h3>
        <div className="row" style={{ margin: "10px 0" }}>
          <input placeholder="قيمة المحفظة (ج.م)" type="number" value={amount} onChange={e => setAmount(e.target.value)} style={{ width: 180 }} />
          <input placeholder="نسبة التطهير %" type="number" step="0.01" value={rate} onChange={e => setRate(e.target.value)} style={{ width: 140 }} />
          <button className="btn primary mini" onClick={calcTahrir}>احسب</button>
        </div>
        {tahrir && <p className="small" style={{ color: "var(--accent2)" }}>{tahrir}</p>}
      </div>

      <div className="card">
        <h3>🕋 صناديق الشريعة (كتالوج مرجعي)</h3>
        <table style={{ marginTop: 8 }}>
          <thead><tr><th>الصندوق</th><th>النوع</th><th>آخر NAV مرجعي</th></tr></thead>
          <tbody>
            {FUNDS_CATALOG.filter(f => f.sh).map(f => (
              <tr key={f.name}>
                <td><b>{f.name}</b></td>
                <td>{f.type}</td>
                <td className="num">{f.nav != null ? NF(f.nav) : "—"}</td>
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
