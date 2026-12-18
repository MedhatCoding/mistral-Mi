import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("universe", Path(__file__).parents[1] / "scripts" / "sync-egx-listed-stocks.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

class ListedUniverseTests(unittest.TestCase):
    def sample(self):
        return {
            "success": True, "totalCount": 2,
            "data": [
                {"isin": "EGS123456789", "reuters": "TEST.CA", "name": "Test Co", "namE_A": "شركة اختبار",
                 "listinG_DATE": "2020-01-01T00:00:00", "listeD_SHARES": 1000, "schedule": "Egyptian securities-Stocks",
                 "lasT_TRADE_DATE": "2026-12-06T00:00:00", "lasT_CP": 10, "markeT_CAP": 10000,
                 "curr": "L.E", "sector": "Industrials", "sectoR_A": "صناعات", "shariah": None},
                {"isin": "EGS987654321", "reuters": "OUTS.CA", "name": "Outside Co", "namE_A": "شركة خارج المؤشر",
                 "listinG_DATE": "2020-01-01T00:00:00", "listeD_SHARES": 2000, "schedule": "Egyptian securities-Stocks",
                 "lasT_TRADE_DATE": "2026-10-01T00:00:00", "lasT_CP": 5, "markeT_CAP": 10000,
                 "curr": "L.E", "sector": "Industrials", "sectoR_A": "صناعات", "shariah": None}
            ]
        }

    def test_counts_unique_stocks_and_index_membership(self):
        index = {"constituents": [{"isin": "EGS123456789"}]}
        categories = {"data": {"categoryA": [{"symboL_CODE": "EGS123456789"}], "categoryB": [], "categoryC": [], "categoryD": [], "shortSelling": [], "sme": []}}
        result = mod.normalize_universe(self.sample(), categories, index)
        self.assertEqual(result["stockCount"], 2)
        self.assertEqual(result["uniqueIsinCount"], 2)
        self.assertEqual(result["apiReportedTotalCount"], 2)
        self.assertEqual(result["apiResponseRowCount"], 2)
        self.assertTrue(result["apiCoverageVerified"])
        self.assertEqual(result["egx33SecurityMatches"], 1)
        self.assertEqual(result["outsideEGX33Count"], 1)
        outside = next(x for x in result["stocks"] if x["ticker"] == "OUTS")
        self.assertEqual(outside["outsideEGX33Status"], "not_assessed_by_EGX33")

    def test_market_cap_freshness_uses_last_trade_date(self):
        result = mod.normalize_universe(self.sample(), {"data": {}}, {"constituents": []})
        by_ticker = {x["ticker"]: x for x in result["stocks"]}
        self.assertTrue(by_ticker["TEST"]["marketCapitalizationFresh"])
        self.assertFalse(by_ticker["OUTS"]["marketCapitalizationFresh"])

    def test_rejects_duplicate_isin(self):
        data = self.sample()
        data["data"][1]["isin"] = data["data"][0]["isin"]
        with self.assertRaises(ValueError):
            mod.normalize_universe(data, {"data": {}}, {"constituents": []})

    def test_rejects_count_mismatch(self):
        data = self.sample()
        data["totalCount"] = 3
        with self.assertRaises(ValueError):
            mod.normalize_universe(data, {"data": {}}, {"constituents": []})

    def test_does_not_use_source_shariah_flag_as_compliance(self):
        result = mod.normalize_universe(self.sample(), {"data": {}}, {"constituents": []})
        self.assertIsNone(result["stocks"][0]["sourceShariahFlag"])
        self.assertFalse(result["automaticShariahApprovalEnabled"])

if __name__ == "__main__":
    unittest.main()
