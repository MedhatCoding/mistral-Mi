/* بيانات الشريعة: نسب التطهير + كتالوج الصناديق — من الأصول الأصلية */

export const PURIFY: Record<string, number> = { EGAS: 0.06, EGAL: 0.73, MPCO: 0.62, MTIE: 0.60, ORAS: 0.87, RACC: 2.00, ACGC: 1.37, ARCC: 2.02, ATQA: 3.54, ETRS: 1.20, MCQE: 3.22, CIRA: 3.49, ETEL: 0.20, ISPH: 0.01, ORWE: 1.87, SKPC: 3.40 };

export const FUNDS_CATALOG = [
  { name: "صندوق أزيموت ذهب (AZG)", nav: 24, type: "ذهب", sh: true },
  { name: "صندوق الشكمجية للمعادن — الإصدار الأول", nav: 0.91, type: "ذهب", sh: true },
  { name: "صندوق الأهلي كابيتال للذهب", nav: 180, type: "ذهب", sh: false },
  { name: "صندوق بلتون إيفولف للذهب", nav: 1.69, type: "ذهب", sh: false },
  { name: "صندوق مباشر للذهب", nav: 12.478, type: "ذهب", sh: false },
  { name: "صندوق CI Asset للذهب — عائد يومي", nav: 1.095, type: "ذهب", sh: false },
  { name: "صندوق هيرميس للذهب — تراكمي يومي", nav: 91.58, type: "ذهب", sh: false },
  { name: "صندوق ثاندر للذهب — الإصدار الأول", nav: 1.087, type: "ذهب", sh: false },
  { name: "صندوق بلتون وفرة — مؤشر الشريعة EGX33", nav: 2.0013, type: "مؤشر شريعة", sh: true },
  { name: "صندوق مصر شريعة إكويتي (CMS) — يتعقب EGX33", nav: null, type: "مؤشر شريعة", sh: true },
];


/**
 * سجل فحص مبدئي لكل الرموز الموجودة في قاعدة أسهم المشروع (111 رمزًا).
 * القائمة القديمة ذات 47 رمزًا ليست إثباتًا شرعيًا؛ جميع الرموز تبدأ دون اعتماد.
 * لا تغيّر status إلى approved إلا بعد توثيق البيانات والمصادر والفترة ومراجعة بشرية مؤهلة.
 */
export type ShariaStatus = "approved" | "not_compliant" | "disputed" | "pending_review" | "insufficient_data";
export type ShariaRegistryEntry = {
  symbol: string;
  status: ShariaStatus;
  reason: string;
  reviewedAt: null;
  financialPeriod: null;
  sourceUrls: string[];
  reviewer: null;
};
const LEGACY_SHARIA_SYMBOLS = ["ACGC","ETEL","OCDI","PHDC","SKPC","TMGH","ETRS","IFAP","LCSW","MASR","MPCO","ORWE","SAUD","MCQE","AMOC","EGAS","FAIT","ATQA","CIRA","EGAL","FAITA","JUFO","ORHD","ADIB","ARCC","ORAS","EFID","OLFI","MTIE","RACC","ICFC","ISPH","RMDA","EFIH","GOUR","CLHO","ABUK","SWDY","MFPC","FWRY","POUL","EGCH","EGTS","ELKA","EMFD","TAQA","MNHD"] as const;
const PROJECT_EGX_SYMBOLS = ["ORAS","COMI","CCAP","FWRY","AMOC","BONY","SIPC","MBSC","ETEL","ARAB","EFIH","HRHO","DAPH","TMGH","GBCO","EGAL","ORHD","ABUK","SVCE","MCQE","PHDC","ADIB","BTFH","MPCI","MPCO","MASR","AIHC","ATQA","TAQA","SKPC","SWDY","AMER","EAST","SCEM","EMFD","ZMID","NIPH","VALU","IEEC","PRDC","EGCH","ELSH","HELI","MCRO","CLHO","MFPC","SDTI","PHAR","LCSW","OFH","OIH","ISPH","ACTF","ALCN","ARCC","HDBK","GOUR","JUFO","AMIA","ELEC","POUL","GPIM","EFID","OCDI","ICFC","EXPA","ISMQ","ASPI","RMDA","CNFN","ENGC","ELKA","NCCW","ETRS","UEGC","ORWE","MOED","RAYA","COSG","MTIE","AIDC","GDWA","OBRI","KABO","UNIP","EGTS","EHDR","CIEB","DSCW","AIFI","MEPA","MPRC","CSAG","ATLC","IDRE","ASCM","ZEOT","ISMA","PRCL","VLMR","ACGC","RACC","MNHD","CIRA","EGAS","SAUD","FAIT","FAITA","IFAP","OLFI","EGS69491M015"] as const;
export const SHARIA_REGISTRY: ShariaRegistryEntry[] = PROJECT_EGX_SYMBOLS.map(symbol => ({
  symbol,
  status: ((LEGACY_SHARIA_SYMBOLS as readonly string[]).includes(symbol) ? "pending_review" : "insufficient_data") as ShariaStatus,
  reason: (LEGACY_SHARIA_SYMBOLS as readonly string[]).includes(symbol)
    ? "تصنيف قديم غير مدعوم داخل المشروع بفحص مالي موثق؛ لا يُعد إثباتًا للتوافق."
    : "لم يُسجل لهذا السهم فحص شرعي موثق داخل المشروع بعد.",
  reviewedAt: null,
  financialPeriod: null,
  sourceUrls: [],
  reviewer: null,
}));
export const SHARIA_CANDIDATES = SHARIA_REGISTRY.map(x => x.symbol);
export const SHARIA_APPROVED = SHARIA_REGISTRY.filter(x => x.status === "approved").map(x => x.symbol);
