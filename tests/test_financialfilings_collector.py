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


    def test_follows_opaque_cursor_until_next_is_null(self):
        first_url = "https://api.financialreports.eu/filings/?countries=EG&cursor=&page_size=100&ordering=-release_datetime&view=full"
        second_url = "https://api.financialreports.eu/filings/?cursor=opaque%2Btoken&page_size=100"
        class Fake:
            def __init__(self): self.urls = []
            def __call__(self, url, key):
                self.urls.append(url)
                if len(self.urls) == 1:
                    return {
                        "results": [{"id": 1, "company": {"country_code": "EG", "isins": ["EGS123456789"]}}],
                        "next": second_url,
                    }
                return {
                    "results": [{"id": 2, "company": {"country_code": "EG", "isins": ["EGS987654321"]}}],
                    "next": None,
                }
        fake = Fake()
        result = mod.collect("secret", self.egx, fake)
        self.assertEqual(fake.urls, [first_url, second_url])
        self.assertEqual(result["recordsFetched"], 2)

    def test_repeated_cursor_url_fails_closed(self):
        repeated_url = "https://api.financialreports.eu/filings/?cursor=loop"
        class Fake:
            def __call__(self, url, key):
                return {"results": [{"id": 1, "company": {"country_code": "EG", "isins": []}}], "next": repeated_url}
        with self.assertRaisesRegex(RuntimeError, "repeated cursor URL"):
            mod.collect("secret", self.egx, Fake())

    def test_quota_exhaustion_becomes_optional_source_status(self):
        result = mod.quota_fallback(RuntimeError(
            'FinancialFilings returned HTTP 429: {"type":"quota_limit_exceeded"}'
        ))
        self.assertEqual(result["status"], "quota_exceeded")
        self.assertEqual(result["recordsFetched"], 0)
        self.assertFalse(result["safety"]["eligibleForRatioExtraction"])

    def test_quota_cooldown_skips_requests_until_monthly_reset(self):
        previous = {
            "status": "quota_exceeded",
            "retryAfter": "2027-01-01",
            "safety": {"secondarySourceOnly": True},
        }
        result = mod.quota_cooldown(previous, today=mod.date(2026, 12, 7))
        self.assertTrue(result["requestSkippedDueToQuotaCooldown"])
        self.assertEqual(result["retryAfter"], "2027-01-01")
        self.assertIn("No FinancialFilings request was made", result["safety"]["note"])

    def test_expired_quota_cooldown_allows_new_month_collection(self):
        previous = {"status": "quota_exceeded", "retryAfter": "2026-12-01"}
        self.assertIsNone(mod.quota_cooldown(previous, today=mod.date(2026, 12, 7)))

    def test_collector_caps_billed_list_requests_per_run(self):
        class Fake:
            def __init__(self): self.calls = 0
            def __call__(self, url, key):
                self.calls += 1
                return {
                    "results": [{"id": self.calls, "company": {"country_code": "EG", "isins": []}}],
                    "next": f"https://api.financialreports.eu/filings/?cursor={self.calls + 1}" if self.calls < 7 else None,
                }
        fake = Fake()
        result = mod.collect("secret", self.egx, fake)
        self.assertEqual(fake.calls, 5)
        self.assertTrue(result["paginationTruncated"])
        self.assertEqual(result["maxListRequestsPerRun"], 5)

    def test_non_quota_errors_are_not_suppressed(self):
        result = mod.quota_fallback(RuntimeError("FinancialFilings returned HTTP 500"))
        self.assertIsNone(result)

    def test_paginated_list_payload(self):
        rows, next_url = mod.rows_from_payload({"results": [[{"id": 1}], [{"id": 2}]], "next": None})
        self.assertEqual([x["id"] for x in rows], [1, 2])
        self.assertIsNone(next_url)

if __name__ == "__main__":
    unittest.main()
