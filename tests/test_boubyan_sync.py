import importlib.util
import string
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import fitz

spec = importlib.util.spec_from_file_location(
    "boubyan_sync", Path(__file__).parents[1] / "scripts" / "sync-boubyan-sharia-universe.py"
)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


def make_tickers(count):
    values = []
    for n in range(count):
        values.append("T" + string.ascii_uppercase[n // 676] + string.ascii_uppercase[(n // 26) % 26] + string.ascii_uppercase[n % 26])
    return values


def make_pdf(tickers, issue_date="22/11/2026", quarter="Q3 2026", approved=True, marked_tickers=(), new_entrants=()):
    doc = fitz.open()
    doc.new_page()
    doc.new_page()
    pages = [doc.load_page(0), doc.load_page(1)]
    header = f"Issue Date: {issue_date}\nList of Sharia Compliant Companies as of {quarter}\n"
    if approved:
        header += "Approved by Boubyan Capital's Sharia Advisory Board\n"
    y = 50
    for line in header.splitlines():
        pages[0].insert_text((40, y), line, fontsize=9)
        y += 14
    for index, ticker in enumerate(tickers):
        page = pages[index // 45]
        row = index % 45
        line = ("> " if ticker in set(marked_tickers) else "") + ticker
        page.insert_text((40, 150 + row * 13), line, fontsize=9)
    if new_entrants:
        pages[1].insert_text((40, 800), "New Entrants " + " - ".join(new_entrants), fontsize=9)
    return doc.tobytes()


class BoubyanSyncTests(unittest.TestCase):
    def test_accepts_and_reports_real_addition_and_removal(self):
        old = make_tickers(90)
        new = old[1:] + ["ZZZZ"]
        old_entries = [{"ticker": ticker, "operatesAccordingToShariahProvisions": False} for ticker in old]
        with tempfile.TemporaryDirectory() as tmp:
            with patch.object(mod, "OUTPUT", Path(tmp) / "not-yet-created.json"):
                result = mod.parse_boubyan_pdf(
                    make_pdf(new),
                    known_tickers=old,
                    eligible_tickers=new,
                    previous_entries=old_entries,
                )
        self.assertEqual(result["totalCompanies"], 90)
        self.assertEqual(result["changeDetection"]["addedTickers"], ["ZZZZ"])
        self.assertEqual(result["changeDetection"]["removedTickers"], [old[0]])
        self.assertTrue(result["changeDetection"]["changesDetected"])


    def test_rejects_new_ticker_not_in_current_egx_universe(self):
        old = make_tickers(90)
        new = old[1:] + ["ZZZZ"]
        with tempfile.TemporaryDirectory() as tmp:
            with patch.object(mod, "OUTPUT", Path(tmp) / "not-yet-created.json"):
                with self.assertRaisesRegex(ValueError, "unrecognized 4-5 letter uppercase tokens"):
                    mod.parse_boubyan_pdf(
                        make_pdf(new),
                        known_tickers=old,
                        eligible_tickers=old,
                        previous_entries=[{"ticker": ticker} for ticker in old],
                    )

    def test_rejects_incomplete_pdf_extraction(self):
        old = make_tickers(90)
        with tempfile.TemporaryDirectory() as tmp:
            with patch.object(mod, "OUTPUT", Path(tmp) / "not-yet-created.json"):
                with self.assertRaisesRegex(ValueError, "recognizable tickers"):
                    mod.parse_boubyan_pdf(
                        make_pdf(old[:40]),
                        known_tickers=old,
                        eligible_tickers=old,
                        previous_entries=[{"ticker": ticker} for ticker in old],
                    )

    def test_rejects_large_unverified_membership_change(self):
        old = make_tickers(90)
        new = old[20:] + make_tickers(20)[-20:]
        # Ensure the added symbols are distinct from the retained baseline.
        new = old[20:] + ["ZAAA", "ZAAB", "ZAAC", "ZAAD", "ZAAE", "ZAAF", "ZAAG", "ZAAH", "ZAAI", "ZAAJ",
                          "ZAAK", "ZAAL", "ZAAM", "ZAAN", "ZAAO", "ZAAP", "ZAAQ", "ZAAR", "ZAAS", "ZAAT"]
        with tempfile.TemporaryDirectory() as tmp:
            with patch.object(mod, "OUTPUT", Path(tmp) / "not-yet-created.json"):
                with self.assertRaisesRegex(ValueError, "safety threshold"):
                    mod.parse_boubyan_pdf(
                        make_pdf(new),
                        known_tickers=old,
                        eligible_tickers=new,
                        previous_entries=[{"ticker": ticker} for ticker in old],
                    )


    def test_reads_current_pdf_sharia_markers_and_new_entrants(self):
        old = make_tickers(90)
        new = old[1:] + ["ZZZZ"]
        old_entries = [{"ticker": ticker, "operatesAccordingToShariahProvisions": False} for ticker in old]
        with tempfile.TemporaryDirectory() as tmp:
            with patch.object(mod, "OUTPUT", Path(tmp) / "not-yet-created.json"):
                result = mod.parse_boubyan_pdf(
                    make_pdf(new, marked_tickers=["ZZZZ"], new_entrants=["ZZZZ"]),
                    known_tickers=old,
                    eligible_tickers=new,
                    previous_entries=old_entries,
                )
        entrant = next(row for row in result["entries"] if row["ticker"] == "ZZZZ")
        self.assertTrue(entrant["operatesAccordingToShariahProvisions"])
        self.assertTrue(entrant["triangleMarkerDetectedInCurrentPdf"])
        self.assertTrue(entrant["newEntrant"])


    def test_rejects_partial_triangle_marker_extraction(self):
        old = make_tickers(90)
        previous = [
            {"ticker": ticker, "operatesAccordingToShariahProvisions": index < 8}
            for index, ticker in enumerate(old)
        ]
        with tempfile.TemporaryDirectory() as tmp:
            with patch.object(mod, "OUTPUT", Path(tmp) / "not-yet-created.json"):
                with self.assertRaisesRegex(ValueError, "Too few Sharia triangle markers"):
                    mod.parse_boubyan_pdf(
                        make_pdf(old, marked_tickers=[old[0]]),
                        known_tickers=old,
                        eligible_tickers=old,
                        previous_entries=previous,
                    )

    def test_rejects_pdf_without_sharia_board_approval(self):
        old = make_tickers(90)
        with tempfile.TemporaryDirectory() as tmp:
            with patch.object(mod, "OUTPUT", Path(tmp) / "not-yet-created.json"):
                with self.assertRaisesRegex(ValueError, "Sharia Advisory Board"):
                    mod.parse_boubyan_pdf(
                        make_pdf(old, approved=False),
                        known_tickers=old,
                        eligible_tickers=old,
                        previous_entries=[{"ticker": ticker} for ticker in old],
                    )


if __name__ == "__main__":
    unittest.main()
