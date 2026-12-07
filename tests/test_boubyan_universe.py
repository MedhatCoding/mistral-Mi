import importlib.util
import unittest
from pathlib import Path
import fitz

spec = importlib.util.spec_from_file_location("boubyan", Path(__file__).parents[1] / "scripts" / "sync-boubyan-sharia-universe.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

def code4(n):
    chars = []
    for _ in range(4):
        chars.append(chr(65 + (n % 26)))
        n //= 26
    return "".join(reversed(chars))

class BoubyanUniverseTests(unittest.TestCase):
    def make_pdf(self, count=111):
        doc = fitz.open()
        page = doc.new_page()
        page.insert_text((40, 40), "List of Sharia Compliant Companies available for trading on the Egyptian Exchange as of Q3 2026")
        page.insert_text((40, 60), "Issue Date: 22/11/2026")
        page.insert_text((40, 80), "Approved by Boubyan Capital’s Sharia Advisory Board")
        for start in range(1, count + 1, 24):
            page = doc.new_page()
            for row in range(start, min(start + 24, count + 1)):
                y = 35 + ((row - start) % 24) * 28
                page.insert_text((35, y), f"{row} Example Listed Company {row} {code4(row)} شركة اختبار {row} {row}")
        return doc.tobytes()

    def test_parses_all_sequential_rows_and_source_metadata(self):
        result = mod.parse_boubyan_pdf(self.make_pdf())
        self.assertEqual(result["totalCompanies"], 111)
        self.assertEqual(result["issueDate"], "2026-11-22")
        self.assertEqual(result["period"], "Q3 2026")
        self.assertEqual(result["entries"][0]["number"], 1)
        self.assertEqual(result["entries"][-1]["number"], 111)

    def test_rejects_partial_or_unparseable_list(self):
        with self.assertRaises(ValueError):
            mod.parse_boubyan_pdf(self.make_pdf(20))

    def test_reconciliation_marks_index_overlap_separately(self):
        snapshot = {
            "entries": [
                {"ticker": "AAA", "number": 1},
                {"ticker": "BBB", "number": 2},
                {"ticker": "CCC", "number": 3},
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
        self.assertEqual(result["entries"][2]["egxListingStatus"], "not_matched_to_current_egx_universe")

if __name__ == "__main__":
    unittest.main()
