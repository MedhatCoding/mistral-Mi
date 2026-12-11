import importlib.util
import json
import unittest
from pathlib import Path
import fitz

ROOT = Path(__file__).parents[1]
spec = importlib.util.spec_from_file_location("boubyan", ROOT / "scripts" / "sync-boubyan-sharia-universe.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

class BoubyanUniverseTests(unittest.TestCase):
    def source_snapshot(self):
        return json.loads((ROOT / "public/data/boubyan-sharia-universe.json").read_text(encoding="utf-8"))

    def known_tickers(self):
        return [row["ticker"] for row in self.source_snapshot()["entries"]]

    def make_pdf(self, tickers=None):
        tickers = tickers or self.known_tickers()
        source = self.source_snapshot()
        marked = {row["ticker"] for row in source["entries"] if row.get("operatesAccordingToShariahProvisions")}
        new_entrants = [row["ticker"] for row in source["entries"] if row.get("newEntrant")]
        doc = fitz.open()
        page = doc.new_page()
        page.insert_text((40, 40), "List of Sharia Compliant Companies available for trading on the Egyptian Exchange as of Q3 2026")
        page.insert_text((40, 60), "Issue Date: 22/11/2026")
        page.insert_text((40, 80), "Approved by Boubyan Capital’s Sharia Advisory Board")
        for start in range(0, len(tickers), 24):
            page = doc.new_page()
            for offset, ticker in enumerate(tickers[start:start + 24]):
                row = start + offset + 1
                y = 35 + offset * 28
                marker = "> " if ticker in marked else ""
                page.insert_text((35, y), f"{row} Example Listed Company {row} {marker}{ticker} شركة اختبار {row} {row}")
        if new_entrants:
            page.insert_text((35, 760), "New Entrants " + " - ".join(new_entrants))
        return doc.tobytes()

    def test_parses_all_reviewed_tickers_and_source_metadata(self):
        known = self.known_tickers()
        result = mod.parse_boubyan_pdf(self.make_pdf(known), known_tickers=known)
        self.assertEqual(result["totalCompanies"], 111)
        self.assertEqual(result["issueDate"], "2026-11-22")
        self.assertEqual(result["period"], "Q3 2026")
        self.assertEqual(result["entries"][0]["number"], 1)
        self.assertEqual(result["entries"][-1]["ticker"], known[-1])

    def test_rejects_partial_or_changed_list(self):
        known = self.known_tickers()
        with self.assertRaises(ValueError):
            mod.parse_boubyan_pdf(self.make_pdf(known[:20]), known_tickers=known)

    def test_reconciliation_marks_index_overlap_separately(self):
        snapshot = {
            "period": "Q3 2026",
            "entries": [
                {"ticker": "AAA", "number": 1},
                {"ticker": "BBB", "number": 2},
                {"ticker": "CCC", "number": 3, "boubyanCompanyName": "Sample Company Ltd", "boubyanCompanyNameArabic": "شركة اختبار", "boubyanEgxAvailability": "available_for_trading_per_boubyan_q3_2026"},
            ]
        }
        egx = {"collectedAt": "2026-12-06", "stocks": [
            {"ticker": "AAA", "isin": "EGS000000001", "isEGX33Member": True, "companyName": "A"},
            {"ticker": "BBB", "isin": "EGS000000002", "isEGX33Member": False, "companyName": "B"},
        ]}
        result = mod.reconcile(snapshot, egx)
        self.assertEqual(result["matchedCurrentEgxCount"], 2)
        self.assertEqual(result["unmatchedEgxCount"], 1)
        self.assertEqual(result["egx33MatchedCount"], 1)
        self.assertEqual(result["entries"][2]["egxListingStatus"], "not_matched_in_current_egx_stock_info_feed")
        self.assertEqual(result["entries"][2]["boubyanEgxAvailability"], "available_for_trading_per_boubyan_q3_2026")
        self.assertEqual(result["entries"][2]["boubyanCompanyName"], "Sample Company Ltd")
        self.assertIn("not evidence of delisting", result["reconciliationNote"])

if __name__ == "__main__":
    unittest.main()
