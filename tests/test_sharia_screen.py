import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("screen", Path(__file__).parents[1] / "scripts" / "evaluate-sharia-screen.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

def ev(field, value):
    return {
        "value": value, "currency": "EGP", "unit": "EGP",
        "evidence": {
            "sourceUrl": "https://beta.egx.com.eg/ar/media-center?tab=financials",
            "page": "2", "quote": field + " extracted from official filing",
            "humanVerified": True
        }
    }

def valid_record():
    return {
        "ticker": "TEST", "financialPeriodEnd": "2026-09-30",
        "statementVerification": "audited", "statementType": "consolidated",
        "marketCapitalizationDate": "2026-12-06",
        "values": {
            "interestBearingDebt": ev("debt", 20),
            "interestTakingDeposits": ev("deposits", 10),
            "prohibitedIncome": ev("prohibited income", 2),
            "totalIncome": ev("total income", 100),
            "marketCapitalization": ev("market cap", 100),
        },
        "businessActivity": {
            "reviewStatus": "reviewed_permissible",
            "evidence": {
                "sourceUrl": "https://beta.egx.com.eg/ar/media-center?tab=disclosures",
                "page": "1", "quote": "Memorandum reviewed",
                "humanVerified": True
            }
        }
    }

class ScreeningTests(unittest.TestCase):
    def test_all_thresholds_pass_but_needs_scholar_review(self):
        result = mod.evaluate_record(valid_record())
        self.assertEqual(result["assessmentStatus"], "screen_passes_numeric_and_documented_activity_review")
        self.assertIsNone(result["finalShariahApproval"])
        self.assertIn("requires_independent_sharia_scholar_review", result["limitations"])

    def test_debt_over_limit_fails(self):
        r = valid_record()
        r["values"]["interestBearingDebt"] = ev("debt", 31)
        self.assertEqual(mod.evaluate_record(r)["assessmentStatus"], "screen_failed")

    def test_prohibited_income_over_limit_fails(self):
        r = valid_record()
        r["values"]["prohibitedIncome"] = ev("prohibited income", 6)
        self.assertEqual(mod.evaluate_record(r)["assessmentStatus"], "screen_failed")

    def test_missing_evidence_is_incomplete(self):
        r = valid_record()
        r["values"]["interestTakingDeposits"]["evidence"]["humanVerified"] = False
        self.assertEqual(mod.evaluate_record(r)["assessmentStatus"], "incomplete")

    def test_uses_fresh_official_egx_market_cap_automatically(self):
        previous = mod.STOCK_UNIVERSE_DATA
        try:
            mod.STOCK_UNIVERSE_DATA = {"stocks": [{
                "ticker": "TEST", "isin": "EGS123456789",
                "marketCapitalization": 100, "marketCapitalizationCurrency": "EGP",
                "marketCapitalizationFresh": True, "lastTradeDate": "2026-12-06",
                "reutersCode": "TEST.CA"
            }]}
            r = valid_record()
            r.pop("isin", None)
            r["values"].pop("marketCapitalization")
            r.pop("marketCapitalizationDate", None)
            result = mod.evaluate_record(r)
            self.assertEqual(result["marketCapitalizationSource"], "official_EGX_stock_info_API")
            self.assertEqual(result["assessmentStatus"], "screen_passes_numeric_and_documented_activity_review")
        finally:
            mod.STOCK_UNIVERSE_DATA = previous

    def test_stale_official_market_cap_is_not_used(self):
        previous = mod.STOCK_UNIVERSE_DATA
        try:
            mod.STOCK_UNIVERSE_DATA = {"stocks": [{
                "ticker": "TEST", "marketCapitalization": 100,
                "marketCapitalizationCurrency": "EGP",
                "marketCapitalizationFresh": False, "lastTradeDate": "2026-04-08"
            }]}
            r = valid_record()
            r["values"].pop("marketCapitalization")
            r.pop("marketCapitalizationDate", None)
            result = mod.evaluate_record(r)
            self.assertEqual(result["assessmentStatus"], "incomplete")
            self.assertEqual(result["ratios"], {})
        finally:
            mod.STOCK_UNIVERSE_DATA = previous

    def test_unverified_statement_cannot_produce_a_numeric_fail(self):
        r = valid_record()
        r["statementVerification"] = "unverified"
        r["values"]["interestBearingDebt"] = ev("debt", 90)
        result = mod.evaluate_record(r)
        self.assertEqual(result["assessmentStatus"], "incomplete")
        self.assertEqual(result["ratios"], {})

    def test_currency_mismatch_is_incomplete(self):
        r = valid_record()
        r["values"]["totalIncome"]["currency"] = "USD"
        self.assertEqual(mod.evaluate_record(r)["assessmentStatus"], "incomplete")

    def test_activity_not_reviewed_is_incomplete(self):
        r = valid_record()
        r["businessActivity"]["reviewStatus"] = "pending"
        self.assertEqual(mod.evaluate_record(r)["assessmentStatus"], "incomplete")

    def test_invalid_zero_denominator_is_incomplete(self):
        r = valid_record()
        r["values"]["marketCapitalization"] = ev("market cap", 0)
        self.assertEqual(mod.evaluate_record(r)["assessmentStatus"], "incomplete")

if __name__ == "__main__":
    unittest.main()
