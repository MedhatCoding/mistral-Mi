"use client";

/* Sharia reference membership, market quotes, purification calculator, and fund catalogue. */

import { useEffect, useState } from "react";
import { FUNDS_CATALOG } from "@/lib/shariaData";
import { RAW, BRANCHES } from "@/lib/repo";
import { fetchJSON, timeAgoAr } from "@/lib/fetchJSON";

type Candle = { d?: string; o?: number; h?: number; l?: number; c: number; v?: number };
type Hist = { stocks?: Record<string, Candle[]> };
type Quote = { ticker: string; price?: number; open?: number; high?: number; low?: number; volume?: number | null; trade_date?: string | null };
type Live = { quotes: Quote[] };
type OfficialConstituent = { isin: string; ticker: string; reutersCode: string; companyName: string; egxShariahFlag: string };
type OfficialIndexSnapshot = { schemaVersion: number; source: string; apiSource: string; collectedAt: string; distinctIsinCount: number; securityCount: number; membershipOnly: boolean; isFatwa: boolean; automaticShariahApprovalEnabled: boolean; pageEvidence: { visibleDomRowsVerified: number; domRowsAreSubsetOfApi: boolean }; constituents: OfficialConstituent[]; outsideIndexStatus: string };
type StockUniverseSnapshot = { schemaVersion: number; collectedAt: string | null; stockCount: number; uniqueIsinCount: number; egx33SecurityMatches: number; outsideEGX33Count: number; stocks: { ticker?: string; companyName?: string; companyNameArabic?: string; isin?: string; isEGX33Member?: boolean; marketCapitalizationFresh: boolean }[]; automaticShariahApprovalEnabled: false };
type BoubyanEntry = { number: number; ticker: string; operatesAccordingToShariahProvisions: boolean; newEntrant: boolean; egxListingStatus?: string; egxIsin?: string | null; egxCompanyName?: string | null; isEGX33Member?: boolean; boubyanCompanyName?: string | null; boubyanCompanyNameArabic?: string | null; boubyanEgxAvailability?: string | null; egxFeedMatchStatus?: string | null };
type BoubyanSnapshot = { schemaVersion: number; source: string; sourceUrl: string; issueDate: string; period: string; totalCompanies: number; entries: BoubyanEntry[]; automaticShariahApprovalEnabled?: false };
type CombinedStock = { identity: string; isin?: string | null; ticker?: string | null; companyName?: string | null; companyNameArabic?: string | null; boubyanCompanyName?: string | null; boubyanCompanyNameArabic?: string | null; boubyanEgxAvailability?: string | null; egxStockInfoFeedMatched?: boolean; egxListed: boolean; boubyanListed: boolean; egx33Member: boolean; referenceStatus: string; requiresIdentityReview: boolean; identityReviewReason?: string };
type ReconciliationIssue = { source: string; ticker?: string | null; isin?: string | null; companyName?: string | null; companyNameArabic?: string | null; reason: string; detail: string; sourceIssueDate?: string; sourcePeriod?: string; sourceUrl?: string; sourceAvailabilityStatement?: string };
type CombinedSnapshot = { schemaVersion: number; generatedAt: string; publicationStatus: string; reconciliationComplete: boolean; counts: { totalUniqueSecurities: number; egxListed: number; boubyanReferenceEntries: number; boubyanListed: number; egx33ReferenceEntries: number; egx33Members: number; inBothSources: number; boubyanOnly: number; egx33Only: number; unmatchedSourceIdentities: number; unmatchedBoubyanReferences: number; unmatchedEGX33References: number }; sourceReconciliationIssues: ReconciliationIssue[]; changeDetection: { baselineAvailable: boolean; changes: { boubyan: { added: string[]; removed: string[] }; egx33: { added: string[]; removed: string[] }; egx_market: { added: string[]; removed: string[] }; newly_in_combined_reference: string[]; no_longer_in_combined_reference: string[] } }; classificationPolicy: { referenceListsAreAcceptedAsExternalShariahSources: boolean; absenceFromBothListsMeansNonCompliant: boolean }; stocks: CombinedStock[] };


const NF = (v: number | null | undefined) => v == null ? "—" : new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(v);
const PCT = (v: number | null | undefined) => v == null ? "—" : (v >= 0 ? "+" : "") + v.toFixed(2) + "%";

export default function ShariaSection() {
  const [rows, setRows] = useState<Record<string, { price: number; chg: number }>>({});
  const [at, setAt] = useState(0);
  const [stale, setStale] = useState(false);
  const [amount, setAmount] = useState("");
  const [rate, setRate] = useState("");
  const [tahrir, setTahrir] = useState("");
  const [officialIndex, setOfficialIndex] = useState<OfficialIndexSnapshot | null>(null);
  const [officialIndexError, setOfficialIndexError] = useState(false);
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
    const out: Record<string, { price: number; chg: number }> = {};
    Object.keys(stocks).forEach(sym => {
      const arr = (stocks[sym] || []).filter(c => c && c.c > 0);
      if (arr.length < 2) return;
      const last = arr[arr.length - 1];
      const prev = arr[arr.length - 2];
      const q = LQ[sym];
      let price = last.c;
      if (q && q.price && q.trade_date !== (last.d || null)) {
        price = q.price;
      }
      const chg = prev.c ? ((price - prev.c) / prev.c) * 100 : 0;
      out[sym] = { price, chg };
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
        if (data.schemaVersion !== 2 || !Array.isArray(data.stocks) || !Array.isArray(data.sourceReconciliationIssues) || data.counts.totalUniqueSecurities !== data.stocks.length || data.classificationPolicy?.referenceListsAreAcceptedAsExternalShariahSources !== true || data.classificationPolicy?.absenceFromBothListsMeansNonCompliant !== false) throw new Error("invalid combined universe");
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
    return !q || String(item.ticker || "").includes(q) || String(item.companyName || "").toUpperCase().includes(q) || String(item.companyNameArabic || "").toUpperCase().includes(q) || String(item.boubyanCompanyName || "").toUpperCase().includes(q) || String(item.boubyanCompanyNameArabic || "").toUpperCase().includes(q) || String(item.isin || "").includes(q);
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
          <h3>☪️ قسم الشريعة — مرجعا EGX33 وبويبيان</h3>
          <span className="muted small">{at ? (stale ? "💾 " : "🛰️ ") + timeAgoAr(at) : ""}</span>
        </div>
        <p className="small muted" style={{ lineHeight: 1.8, marginTop: 6 }}>
          نعتمد عضوية EGX33 وقائمة بويبيان كمرجعين خارجيين للتوافق الشرعي، مع إظهار المصدر والإصدار لكل سهم. عدم ظهور السهم في أي منهما يعني فقط أنه غير مدرج في المرجعين الحاليين، وليس حكمًا بعدم التوافق.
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
          <p className="muted small" style={{ marginTop: 8 }}>نعتمد عضوية السهم في مؤشر EGX33 للشريعة كمرجع شرعي صادر عن البورصة. التطبيق يعرض حالة العضوية وتاريخ المزامنة، ولا يصدر فتوى مستقلة أو توصية شراء وبيع.</p>
          <a className="small" href={officialIndex.source} target="_blank" rel="noreferrer">فتح صفحة المكونات الرسمية في البورصة</a>
        </> : <p className="small muted">{officialIndexError ? "لم تُنشر لقطة موثقة بعد. لن نعرض قائمة ثابتة على أنها القائمة الحالية." : "جارٍ تحميل القائمة الرسمية..."}</p>}
        <p className="small muted" style={{ marginTop: 8 }}>الأسهم خارج EGX33: غير مدرجة في هذا المرجع تحديدًا. قد تكون مدرجة في قائمة بويبيان أو مرجع آخر، ولا يعني غيابها من EGX33 عدم التوافق.</p>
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
          {combinedUniverse.publicationStatus !== "complete" && <p className="small muted" style={{ lineHeight: 1.8 }}>حالة اللقطة: تحتاج استكمال مطابقة ({combinedUniverse.sourceReconciliationIssues.length} مرجعًا غير مربوط بسجل EGX). القائمة أدناه تعرض هذه المراجع منفصلة ولا تضيفها إلى عدد الأوراق المقيدة.</p>}
          <p className="small muted" style={{ lineHeight: 1.8 }}>نعتمد EGX33 وقائمة بويبيان كمرجعين خارجيين موثوقين للتوافق الشرعي. يحتفظ التطبيق بعضوية كل مصدر منفصلة حتى لا ينسب اعتماد أحدهما للآخر. السهم الموجود في أي منهما يظهر كمدرج في ذلك المرجع؛ وعدم وجوده في الاثنين لا يعني تلقائيًا أنه غير متوافق.</p>
          <div className="grid grid-3">
            <div><strong className="num">{NF(combinedUniverse.counts.boubyanReferenceEntries)}</strong><div className="small muted">قائمة بويبيان</div></div>
            <div><strong className="num">{NF(combinedUniverse.counts.egx33ReferenceEntries)}</strong><div className="small muted">مكونات EGX33</div></div>
            <div><strong className="num">{NF(combinedUniverse.counts.inBothSources)}</strong><div className="small muted">مشتركة بين المصدرين</div></div>
          </div>
          <p className="small muted">مطابق في سجل EGX: بويبيان {NF(combinedUniverse.counts.boubyanListed)} · EGX33 {NF(combinedUniverse.counts.egx33Members)} · مراجع غير مطابقة: {NF(combinedUniverse.counts.unmatchedSourceIdentities)}</p>
          <div className="row" style={{ margin: "10px 0" }}>
            <input placeholder="ابحث بالاسم أو الرمز أو ISIN" value={combinedQuery} onChange={e => setCombinedQuery(e.target.value)} style={{ width: "min(100%, 320px)" }} />
            <span className="small muted">{filteredCombined.length} من {combinedCandidates.length}</span>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table style={{ marginTop: 8 }}>
              <thead><tr><th>الشركة</th><th>الرمز</th><th>المصدر</th><th>ISIN</th></tr></thead>
              <tbody>{filteredCombined.map(item => <tr key={item.identity}>
                <td><b>{item.companyNameArabic || item.boubyanCompanyNameArabic || item.companyName || item.boubyanCompanyName || item.ticker || "—"}</b>{item.requiresIdentityReview && <div className="small muted">اسم بوبيان محفوظ؛ مطابقة ISIN مع تغذية EGX ما زالت مطلوبة</div>}</td>
                <td className="num">{item.ticker || "—"}</td>
                <td>{item.referenceStatus === "both_sources" ? "بويبيان + EGX33" : item.referenceStatus === "boubyan_only" ? "بويبيان فقط" : "EGX33 فقط"}</td>
                <td className="num">{item.isin || "مطلوب مراجعة"}</td>
              </tr>)}</tbody>
            </table>
          </div>
          {combinedUniverse.sourceReconciliationIssues.length > 0 && <div style={{ marginTop: 10, padding: 10, border: "1px solid var(--border)", borderRadius: 10 }}>
            <b>مراجع تحتاج مطابقة مع سجل البورصة الرسمي ({combinedUniverse.sourceReconciliationIssues.length})</b>
            <p className="small muted">هذه السجلات محفوظة كمشكلات مطابقة فقط، وليست جزءًا من إجمالي الأوراق المقيدة في EGX. لا نستنتج من عدم المطابقة أنها غير مقيدة أو ملغاة.</p>
            <div style={{ overflowX: "auto" }}><table><thead><tr><th>المصدر</th><th>الرمز</th><th>الاسم</th><th>ISIN</th></tr></thead><tbody>{combinedUniverse.sourceReconciliationIssues.map((issue, i) => <tr key={issue.source + "-" + (issue.ticker || i)}><td>{issue.source}</td><td className="num">{issue.ticker || "—"}</td><td>{issue.companyNameArabic || issue.companyName || "—"}</td><td className="num">{issue.isin || "غير متاح"}</td></tr>)}</tbody></table></div>
          </div>}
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
          مرجع ربع سنوي صادر عن بويبيان كابيتال ومراجع من هيئتها الشرعية. نعتمد إدراج السهم في هذا الإصدار كمرجع توافق شرعي، بما في ذلك الأسهم خارج EGX33. يتغير الاعتماد بتغير الإصدار؛ ولا يعيد التطبيق إصدار فتوى مستقلة.
        </p>
        <p className="small muted">▶ علامة إضافية يوردها ملف المصدر لبعض الشركات · 🟩 دخول جديد في هذا الإصدار. إدراج السهم في القائمة هو المرجع الأساسي، وليس وجود العلامة الإضافية وحده.</p>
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
                const name = match?.companyNameArabic || match?.companyName || item.egxCompanyName || item.boubyanCompanyNameArabic || item.boubyanCompanyName || item.ticker;
                const indexStatus = match ? (match.isEGX33Member ? "ضمن EGX33" : "خارج EGX33") : item.boubyanEgxAvailability === "available_for_trading_per_boubyan_q3_2026" ? "بوبيان تدرجه ضمن المتاح للتداول في EGX — Q3 2026؛ غير مطابق في تغذية EGX الحالية فقط" : !stockUniverse ? "بانتظار المطابقة" : "غير مطابق في تغذية EGX الحالية — يحتاج مراجعة هوية";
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
            تمت مطابقة {boubyan.entries.filter(item => stockUniverse?.stocks.some(stock => stock.ticker === item.ticker)).length} من {boubyan.totalCompanies} رمزًا مع تغذية بيانات EGX الحالية. عدم المطابقة لا يعني أن السهم غير مقيد أو ملغى؛ قائمة بوبيان Q3 2026 تصف هذه الشركات بأنها متاحة للتداول في البورصة المصرية، مع استمرار مراجعة ربط ISIN.
          </p>
          <a className="small" href={boubyan.sourceUrl} target="_blank" rel="noreferrer">فتح ملف بويبيان الأصلي</a>
        </> : <p className="small muted">{boubyanError ? "ملف قائمة بويبيان غير متاح أو لم يجتز التحقق؛ لم نعرض قائمة تخمينية." : "جارٍ تحميل القائمة..."}</p>}
      </div>

      <div className="card">
        <div className="row-between">
          <h3>أسعار الأسهم المدرجة في أحد المرجعين</h3>
          <span className="muted small">{at ? (stale ? "بيانات تاريخية" : "آخر تحديث") + " · " + timeAgoAr(at) : "بانتظار الأسعار"}</span>
        </div>
        <p className="small muted">الأسعار والتغيرات للمتابعة السوقية فقط. حالة التوافق مأخوذة حصريًا من عضوية EGX33 أو قائمة بويبيان أعلاه، ولا يصدر محرك الأسعار أي قرار شرعي.</p>
        <div style={{ overflowX: "auto" }}>
          <table style={{ marginTop: 8 }}>
            <thead><tr><th>الشركة</th><th>الرمز</th><th>المصدر الشرعي</th><th>السعر</th><th>التغير</th></tr></thead>
            <tbody>
              {combinedCandidates.map(item => {
                const quote = item.ticker ? rows[item.ticker] : undefined;
                const source = item.boubyanListed && item.egx33Member ? "بويبيان + EGX33" : item.boubyanListed ? "بويبيان" : "EGX33";
                return <tr key={item.identity}>
                  <td><b>{item.companyName || item.ticker || "—"}</b></td>
                  <td className="num">{item.ticker || "—"}</td>
                  <td>{source}</td>
                  <td className="num">{quote ? NF(quote.price) : "—"}</td>
                  <td className="num" style={{ color: quote && quote.chg >= 0 ? "var(--green)" : "var(--red)" }}>{quote ? PCT(quote.chg) : "—"}</td>
                </tr>;
              })}
            </tbody>
          </table>
        </div>
        <button className="btn mini" style={{ marginTop: 10 }} onClick={load}>🔄 تحديث الأسعار</button>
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
