/**
 * محرك فحص مالي أولي قابل للتدقيق.
 * النسب أدناه إعدادات تشغيلية شائعة للفحص وليست فتوى أو ادعاءً بأنها تمثل وحدها نص AAOIFI.
 * اجتياز الحساب ينتج candidate_pass فقط؛ الاعتماد النهائي يتطلب مراجعة شرعية موثقة.
 */
export type ScreeningInputs = {
  totalAssets?: number | null;
  marketCapitalization?: number | null;
  interestBearingDebt?: number | null;
  interestBearingDepositsAndInvestments?: number | null;
  nonPermissibleIncome?: number | null;
  totalRevenue?: number | null;
  prohibitedCoreActivity?: boolean | null;
};
export type ScreeningThresholds = {
  debtToMarketCapMax: number;
  interestAssetsToMarketCapMax: number;
  nonPermissibleIncomeToRevenueMax: number;
};
export const DEFAULT_SCREENING_THRESHOLDS: ScreeningThresholds = {
  debtToMarketCapMax: 0.30,
  interestAssetsToMarketCapMax: 0.30,
  nonPermissibleIncomeToRevenueMax: 0.05,
};
export type ScreeningResult = {
  status: "insufficient_data" | "not_compliant" | "candidate_pass";
  ratios: { debtToMarketCap: number | null; interestAssetsToMarketCap: number | null; nonPermissibleIncomeToRevenue: number | null };
  failedChecks: string[];
  missingFields: string[];
  note: string;
};
const validNonNegative = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
const ratio = (n: number | null, d: number | null): number | null => n == null || d == null || d <= 0 ? null : n / d;
export function screenFinancials(input: ScreeningInputs, thresholds: ScreeningThresholds = DEFAULT_SCREENING_THRESHOLDS): ScreeningResult {
  const missingFields: string[] = [];
  const required: (keyof ScreeningInputs)[] = ["marketCapitalization", "interestBearingDebt", "interestBearingDepositsAndInvestments", "nonPermissibleIncome", "totalRevenue", "prohibitedCoreActivity"];
  for (const key of required) {
    const value = input[key];
    if (key === "prohibitedCoreActivity") {
      if (value == null) missingFields.push(key);
    } else if (!validNonNegative(value) || ((key === "marketCapitalization" || key === "totalRevenue") && value === 0)) {
      missingFields.push(key);
    }
  }
  const debt = validNonNegative(input.interestBearingDebt) ? input.interestBearingDebt : null;
  const mcap = validNonNegative(input.marketCapitalization) && input.marketCapitalization > 0 ? input.marketCapitalization : null;
  const interestAssets = validNonNegative(input.interestBearingDepositsAndInvestments) ? input.interestBearingDepositsAndInvestments : null;
  const income = validNonNegative(input.nonPermissibleIncome) ? input.nonPermissibleIncome : null;
  const revenue = validNonNegative(input.totalRevenue) && input.totalRevenue > 0 ? input.totalRevenue : null;
  const ratios = { debtToMarketCap: ratio(debt, mcap), interestAssetsToMarketCap: ratio(interestAssets, mcap), nonPermissibleIncomeToRevenue: ratio(income, revenue) };
  const failedChecks: string[] = [];
  if (input.prohibitedCoreActivity === true) failedChecks.push("prohibited_core_activity");
  if (ratios.debtToMarketCap != null && ratios.debtToMarketCap > thresholds.debtToMarketCapMax) failedChecks.push("debt_ratio");
  if (ratios.interestAssetsToMarketCap != null && ratios.interestAssetsToMarketCap > thresholds.interestAssetsToMarketCapMax) failedChecks.push("interest_assets_ratio");
  if (ratios.nonPermissibleIncomeToRevenue != null && ratios.nonPermissibleIncomeToRevenue > thresholds.nonPermissibleIncomeToRevenueMax) failedChecks.push("non_permissible_income_ratio");
  const status = failedChecks.length ? "not_compliant" : missingFields.length ? "insufficient_data" : "candidate_pass";
  return { status, ratios, failedChecks, missingFields, note: status === "candidate_pass" ? "اجتاز الحساب الأولي فقط؛ لا يصبح معتمدًا دون توثيق المصادر ومراجعة شرعية بشرية." : status === "not_compliant" ? "أخفق في فحص واحد على الأقل وفق الحدود التشغيلية المحددة." : "بيانات الفحص غير مكتملة؛ يُمنع اعتباره متوافقًا." };
}
