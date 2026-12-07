import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("financialfilings", Path(__file__).parents[1] / "scripts" / "collect-financialfilings.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

class FinancialFilingsTests(unittest.TestCase):
    def setUp(self):
        self.egx = {"stocks": [
            {"isin": "EGS123456789", "ticker": "TEST"},
            {"isin": "EGS987654321", "ticker": "TESTA"},
        ]}

    def test_match_requires_exact_isin(self):
        record = mod.normalize_filing({
            "id": 10, "title": "Quarterly results",
            "company": {"name": "Test Company", "country_code": "EG", "isins": ["EGS123456789"]},
            "filing_type": {"code": "IR"}, "release_datetime": "2026-11-01T10:00:00Z"
        }, {x["isin"]: x for x in self.egx["stocks"]})
        self.assertEqual(record["egxMatchStatus"], "matched_by_isin")
        self.assertEqual(record["matchedEgxTickers"], ["TEST"])
        self.assertFalse(record["eligibleForRatioExtraction"])
        self.assertFalse(record["officialEgxVerified"])

    def test_ticker_or_name_without_isin_never_matches(self):
        record = mod.normalize_filing({
            "company": {"name": "TEST", "country_code": "EG", "isins": []}
        }, {x["isin"]: x for x in self.egx["stocks"]})
        self.assertEqual(record["egxMatchStatus"], "not_matched_by_isin")

    def test_foreign_company_is_filtered_after_provider_response(self):
        class Fake:
            def __init__(self): self.called = 0
            def __call__(self, url, key):
                self.called += 1
                return [{"id": 1, "company": {"country_code": "US", "isins": ["EGS123456789"]}}]
        result = mod.collect("secret", self.egx, Fake())
        self.assertEqual(result["recordsFetched"], 0)

    def test_paginated_list_payload(self):
        rows, next_url = mod.rows_from_payload({"results": [[{"id": 1}], [{"id": 2}]], "next": None})
        self.assertEqual([x["id"] for x in rows], [1, 2])
        self.assertIsNone(next_url)

if __name__ == "__main__":
    unittest.main()
