import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("extractor", Path(__file__).parents[1] / "scripts" / "extract-egx-financials.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


class ExtractionTests(unittest.TestCase):
    def test_arabic_digits_and_decimal(self):
        self.assertEqual(mod.parse_number("١٢٣٫٤٥"), 123.45)

    def test_beta_pdf_url_falls_back_to_official_www_host(self):
        urls = mod.pdf_url_candidates("https://beta.egx.com.eg/downloads/Bulletins/348439_1.pdf")
        self.assertEqual(urls, [
            "https://beta.egx.com.eg/downloads/Bulletins/348439_1.pdf",
            "https://www.egx.com.eg/downloads/Bulletins/348439_1.pdf",
        ])

    def test_non_beta_pdf_url_is_not_rewritten(self):
        url = "https://www.egx.com.eg/downloads/Bulletins/340297_1.pdf"
        self.assertEqual(mod.pdf_url_candidates(url), [url])

    def test_thousands_separator(self):
        self.assertEqual(mod.parse_number("1,234,567"), 1234567.0)

    def test_parenthesized_negative(self):
        self.assertEqual(mod.parse_number("(1,250.75)"), -1250.75)

    def test_extracts_revenue_with_evidence(self):
        text = "Page one\nTotal revenue 1,250.00 1,100.00\n"
        found = mod.collect_candidates(text)
        self.assertIn("total_revenue", found)
        row = found["total_revenue"][0]
        self.assertEqual(row["page"], 1)
        self.assertEqual(len(row["numericCandidates"]), 2)
        self.assertEqual([x["value"] for x in row["numericCandidates"]], [1250.0, 1100.0])
        self.assertEqual(row["selectionStatus"], "requires_period_and_unit_review")

    def test_extracts_total_income_candidate(self):
        found = mod.collect_candidates("Total income 1,500.00\\n")
        self.assertIn("total_income", found)
        self.assertEqual(found["total_income"][0]["classificationStatus"], "requires_accounting_line_item_review")

    def test_interest_income_requires_sharia_classification(self):
        found = mod.collect_candidates("Interest income 120.00\\n")
        self.assertIn("interest_income", found)
        self.assertEqual(found["interest_income"][0]["classificationStatus"], "requires_sharia_income_classification_review")

    def test_page_boundaries_are_preserved(self):
        text = "Page one\fPage two\nTotal revenue 2,500.00 2,000.00\n"
        found = mod.collect_candidates(text)
        row = found["total_revenue"][0]
        self.assertEqual(row["page"], 2)

    def test_does_not_treat_cash_as_interest_bearing_deposit(self):
        text = "Cash and cash equivalents 5,000.00\n"
        found = mod.collect_candidates(text)
        self.assertNotIn("interest_bearing_deposits", found)


if __name__ == "__main__":
    unittest.main()
