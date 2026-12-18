import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    "summary_evidence", Path(__file__).parents[1] / "scripts" / "extract-egx-summary-evidence.py"
)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

class SummaryEvidenceTests(unittest.TestCase):
    def record(self, raw, **kwargs):
        value = {"id": "123", "rawSummary": raw, "currency": "EGP",
                 "period": {"start": "2026-01-01", "end": "2026-09-30"},
                 "statementScope": "consolidated", "disclosureUrl": "https://beta.egx.com.eg/ar/news/123",
                 "publishedAt": "2026-12-01T10:00:00"}
        value.update(kwargs)
        return value

    def test_arabic_thousand_unit_spelling_variants(self):
        for label in ("بالالف", "بالألف", "بالآلاف"):
            with self.subTest(label=label):
                self.assertEqual(mod.unit_scale("القيمة " + label)[0], 1000)
        self.assertEqual(mod.unit_scale("القيمة بال ألف")[0], 1000)

    def test_arabic_net_profit_and_thousands(self):
        rows = mod.extract_record(self.record("صافي الربح: 87,183 القيمة بالالف"))
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["metric"], "net_profit")
        self.assertEqual(rows[0]["normalizedValue"], 87183000)
        self.assertEqual(rows[0]["status"], "needs_review")

    def test_arabic_digits_and_parenthesized_negative(self):
        rows = mod.extract_record(self.record("صافي الخسارة: (٢٬١٤٨٬٧١٨) دولار أمريكي"))
        self.assertEqual(rows[0]["parsedValue"], -2148718)
        self.assertIsNone(rows[0]["normalizedValue"])

    def test_english_revenue(self):
        rows = mod.extract_record(self.record("Total revenue: 1,234,567 in thousands"))
        self.assertEqual(rows[0]["metric"], "revenue")
        self.assertEqual(rows[0]["normalizedValue"], 1234567000)

    def test_missing_units_do_not_normalize(self):
        rows = mod.extract_record(self.record("صافي الربح: 1000"))
        self.assertIsNone(rows[0]["normalizedValue"])
        self.assertEqual(rows[0]["unitStatus"], "missing_scale")

    def test_comparison_period_is_not_misread_as_current(self):
        rows = mod.extract_record(self.record("صافي الربح لفترة المقارنة: 500"))
        self.assertEqual(rows, [])

    def test_ambiguous_duplicate_metric_is_flagged(self):
        rows = mod.extract_record(self.record("صافي الربح: 100 صافي الربح: 120 القيمة بالالف"))
        self.assertEqual(len(rows), 2)
        self.assertTrue(all(x["status"] == "ambiguous_duplicate_metric" for x in rows))

    def test_currency_and_period_provenance_are_preserved(self):
        rows = mod.extract_record(self.record("Net profit: 50 in thousands", currency="USD"))
        self.assertEqual(rows[0]["currency"], "USD")
        self.assertEqual(rows[0]["period"]["end"], "2026-09-30")
        self.assertEqual(rows[0]["sourceDisclosureId"], "123")
        self.assertFalse(rows[0]["eligibleForRatioCalculation"])

    def test_unsupported_line_is_ignored(self):
        self.assertEqual(mod.extract_record(self.record("صافي الأصول: 999999")), [])

if __name__ == "__main__": unittest.main()
