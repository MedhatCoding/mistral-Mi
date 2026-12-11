import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("collector", Path(__file__).parents[1] / "scripts" / "collect-egx-disclosures.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

class CollectorTests(unittest.TestCase):
    def test_extracts_official_pdf_links_only(self):
        html = '<a href="/downloads/Bulletins/123_1.pdf">Arabic PDF</a><a href="https://evil.example/file.pdf">bad</a><a href="/news/123">news</a>'
        links = mod.official_pdf_attachments(html)
        self.assertEqual(len(links), 1)
        self.assertEqual(links[0]["url"], "https://beta.egx.com.eg/downloads/Bulletins/123_1.pdf")

    def test_normalizes_ticker_isin_period_and_currency(self):
        row = {
            "code": 123, "dateStamp": "2026-12-06T10:00:00",
            "heading": "Example Co (TEST.CA) Reports 9 Months Consolidated Results",
            "headingArabic": "شركة مثال (TEST.CA) تعلن نتائج أعمالها المجمعة",
            "content": "Company Name: Example Co<br>ISIN Code: EGS123456789<br>Currency: EGP<br>F/S Consolidated Period: From 01/01/2026 To 30/09/2026<br>Audit Status: Reviewed<br><a href='/downloads/Bulletins/123_1.pdf'>PDF</a>",
            "contentArabic": ""
        }
        got = mod.normalize_record(row)
        self.assertEqual(got["companySymbols"], ["TEST"])
        self.assertEqual(got["isin"], "EGS123456789")
        self.assertEqual(got["currency"], "EGP")
        self.assertEqual(got["period"]["end"], "2026-09-30")
        self.assertEqual(got["statementScope"], "consolidated")
        self.assertEqual(len(got["attachments"]), 1)

    def test_arabic_standalone_scope_is_not_misread_as_consolidated(self):
        row = {
            "code": 124, "heading": "Company (TEST.CA)",
            "headingArabic": "الشركة (TEST.CA) نتائج غير مجمعة",
            "content": "Company Name: Example<br>ISIN Code: EGS123456789<br>Currency: EGP<br>F/S Standalone Period: From 01/01/2026 To 30/09/2026<br><a href='/downloads/Bulletins/124_1.pdf'>PDF</a>",
            "contentArabic": "القوائم المالية غير المجمعة"
        }
        self.assertEqual(mod.normalize_record(row)["statementScope"], "standalone")

    def test_rejects_unsuccessful_api_payload(self):
        with self.assertRaises(ValueError):
            mod.normalize_payload({"success": False, "data": []})

    def test_rejects_missing_data_array(self):
        with self.assertRaises(ValueError):
            mod.normalize_payload({"success": True, "totalCount": 0})

    def test_rejects_total_count_smaller_than_page(self):
        with self.assertRaises(ValueError):
            mod.normalize_payload({"success": True, "totalCount": 0, "data": [{}]})

if __name__ == "__main__":
    unittest.main()
