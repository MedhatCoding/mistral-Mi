import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("review_queue", Path(__file__).parents[1] / "scripts" / "build-sharia-review-queue.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

class ReviewQueueTests(unittest.TestCase):
    def test_preserves_pdf_page_line_and_candidates(self):
        extraction = {
            "generatedAt": "2026-12-06T00:00:00Z",
            "records": [{
                "companySymbols": ["TEST"], "isin": "EGS123456789",
                "period": {"start": "2026-01-01", "end": "2026-09-30"},
                "currency": "EGP", "statementScope": "consolidated",
                "attachments": [{
                    "url": "https://beta.egx.com.eg/downloads/Bulletins/1.pdf",
                    "label": "Arabic PDF", "sourceTextSha256": "abc",
                    "candidateLineItems": {
                        "interest_bearing_debt": [{
                            "page": 4, "line": 12, "rawText": "Bank loans 100",
                            "numericCandidates": [{"raw": "100", "value": 100.0}]
                        }]
                    }
                }]
            }]
        }
        queue = mod.build_queue(extraction)
        self.assertEqual(len(queue), 1)
        self.assertEqual(queue[0]["source"]["page"], 4)
        self.assertEqual(queue[0]["source"]["line"], 12)
        self.assertEqual(queue[0]["reviewStatus"], "pending_human_verification")
        self.assertFalse(queue[0]["humanVerified"])
        self.assertFalse(queue[0]["canFeedRatioEngine"])

    def test_unavailable_pdf_still_creates_blocked_review_item(self):
        extraction = {
            "records": [{
                "companySymbols": ["TEST"], "isin": "EGS123456789",
                "title": "Test issuer financial statements",
                "disclosureUrl": "https://beta.egx.com.eg/ar/news/123",
                "period": {"start": "2026-01-01", "end": "2026-09-30"},
                "currency": "EGP", "statementScope": "standalone",
                "attachments": [{
                    "url": "https://beta.egx.com.eg/downloads/Bulletins/1.pdf",
                    "label": "English PDF", "status": "unavailable",
                    "error": "official_egx_pdf_unavailable:http_404"
                }]
            }]
        }
        queue = mod.build_queue(extraction)
        self.assertEqual(len(queue), 1)
        self.assertEqual(queue[0]["candidateField"], "financial_statement_evidence_unavailable")
        self.assertEqual(queue[0]["reviewStatus"], "blocked_pending_source_retrieval")
        self.assertEqual(queue[0]["source"]["url"], "https://beta.egx.com.eg/ar/news/123")
        self.assertFalse(queue[0]["canFeedRatioEngine"])
        self.assertIn("full_financial_statement_not_retrieved", queue[0]["blockers"])

    def test_empty_extraction_yields_empty_queue(self):
        self.assertEqual(mod.build_queue({"records": []}), [])

if __name__ == "__main__":
    unittest.main()
