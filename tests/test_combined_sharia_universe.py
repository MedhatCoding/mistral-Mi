import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    "combined_universe", Path(__file__).parents[1] / "scripts" / "build-egx-sharia-universe.py"
)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


class CombinedUniverseTests(unittest.TestCase):
    def setUp(self):
        self.egx = {"sourceApi": "egx-api", "collectedAt": "2026-12-07", "stockCount": 2, "stocks": [
            {"isin": "EGS000000001", "ticker": "AAA", "companyName": "A", "reutersCode": "AAA.CA"},
            {"isin": "EGS000000002", "ticker": "BBB", "companyName": "B", "reutersCode": "BBB.CA"},
        ]}
        self.boubyan = {"sourceUrl": "boubyan-pdf", "issueDate": "2026-11-22", "period": "Q3 2026", "totalCompanies": 2, "entries": [
            {"ticker": "AAA", "egxIsin": "EGS000000001", "operatesAccordingToShariahProvisions": False},
            {"ticker": "CCC", "operatesAccordingToShariahProvisions": True},
        ]}
        self.egx33 = {"apiSource": "egx33-api", "collectedAt": "2026-12-07", "securityCount": 2, "constituents": [
            {"isin": "EGS000000001", "ticker": "AAA", "reutersCode": "AAA.CA"},
            {"isin": "EGS000000004", "ticker": "DDD", "reutersCode": "DDD.CA"},
        ]}

    def test_union_keeps_all_three_populations_and_provenance(self):
        result = mod.build_universe(self.egx, self.boubyan, self.egx33)
        by_ticker = {x["ticker"]: x for x in result["stocks"]}
        self.assertEqual(result["counts"]["totalUniqueSecurities"], 4)
        self.assertEqual(by_ticker["AAA"]["referenceStatus"], "both_sources")
        self.assertEqual(by_ticker["BBB"]["referenceStatus"], "neither_reference")
        self.assertEqual(by_ticker["CCC"]["referenceStatus"], "boubyan_only")
        self.assertEqual(by_ticker["DDD"]["referenceStatus"], "egx33_only")
        self.assertFalse(result["classificationPolicy"]["boubyanAndEgx33AreEquivalent"])
        self.assertTrue(result["classificationPolicy"]["referenceListsAreAcceptedAsExternalShariahSources"])
        self.assertFalse(result["classificationPolicy"]["absenceFromBothListsMeansNonCompliant"])

    def test_detects_additions_and_removals_per_source(self):
        first = mod.build_universe(self.egx, self.boubyan, self.egx33)
        changed_boubyan = dict(self.boubyan, entries=[self.boubyan["entries"][0]])
        changed_egx33 = dict(self.egx33, constituents=[self.egx33["constituents"][0]])
        baseline_egx = dict(self.egx, stocks=[self.egx["stocks"][0]])
        changed_egx = dict(self.egx, stocks=[self.egx["stocks"][0], self.egx["stocks"][1]])
        first = mod.build_universe(baseline_egx, self.boubyan, self.egx33)
        second = mod.build_universe(changed_egx, changed_boubyan, changed_egx33, previous=first)
        changes = second["changeDetection"]["changes"]
        self.assertIn("TICKER:CCC", changes["boubyan"]["removed"])
        self.assertIn("ISIN:EGS000000004", changes["egx33"]["removed"])
        self.assertIn("ISIN:EGS000000002", changes["egx_market"]["added"])

    def test_preserves_unmatched_source_entries_for_review(self):
        result = mod.build_universe(self.egx, self.boubyan, self.egx33)
        row = next(x for x in result["stocks"] if x["ticker"] == "CCC")
        self.assertFalse(row["egxListed"])
        self.assertTrue(row["boubyanListed"])
        self.assertTrue(row["requiresIdentityReview"])

    def test_empty_or_invalid_identity_is_rejected(self):
        bad = dict(self.egx, stocks=[{"companyName": "No identifier"}])
        with self.assertRaises(ValueError):
            mod.build_universe(bad, self.boubyan, self.egx33)


if __name__ == "__main__":
    unittest.main()
