import importlib.util
import unittest
from pathlib import Path
spec=importlib.util.spec_from_file_location("combined_universe",Path(__file__).parents[1]/"scripts"/"build-egx-sharia-universe.py")
mod=importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
class CombinedUniverseTests(unittest.TestCase):
 def setUp(self):
  self.egx={"sourceApi":"egx-api","sourcePage":"egx-page","collectedAt":"2026-12-07","stockCount":2,"uniqueIsinCount":2,"stocks":[{"isin":"EGS000000001","ticker":"AAA","companyName":"A"},{"isin":"EGS000000002","ticker":"BBB","companyName":"B"}]}
  self.boubyan={"sourceUrl":"boubyan-pdf","issueDate":"2026-11-22","period":"Q3 2026","totalCompanies":2,"entries":[{"ticker":"AAA","egxIsin":"EGS000000001","operatesAccordingToShariahProvisions":False},{"ticker":"CCC","boubyanCompanyName":"C Company","boubyanCompanyNameArabic":"شركة ج"}]}
  self.egx33={"apiSource":"egx33-api","collectedAt":"2026-12-07","securityCount":2,"constituents":[{"isin":"EGS000000001","ticker":"AAA"},{"isin":"EGS000000002","ticker":"BBB"}]}
 def test_only_official_egx_master_is_emitted(self):
  r=mod.build_universe(self.egx,self.boubyan,self.egx33)
  self.assertEqual(len(r["stocks"]),2); self.assertEqual(r["counts"]["totalUniqueSecurities"],2)
  self.assertEqual(r["counts"]["boubyanReferenceEntries"],2); self.assertEqual(r["counts"]["boubyanListed"],1)
  self.assertEqual(r["counts"]["unmatchedBoubyanReferences"],1)
  self.assertTrue(all(x["identity"].startswith("ISIN:") for x in r["stocks"]))
 def test_memberships_remain_independent(self):
  r=mod.build_universe(self.egx,self.boubyan,self.egx33); by={x["ticker"]:x for x in r["stocks"]}
  self.assertEqual(by["AAA"]["referenceStatus"],"both_sources"); self.assertEqual(by["BBB"]["referenceStatus"],"egx33_only")
  self.assertFalse(r["classificationPolicy"]["boubyanAndEgx33AreEquivalent"])
  self.assertFalse(r["classificationPolicy"]["absenceFromBothListsMeansNonCompliant"])
 def test_unmatched_reference_is_quarantined(self):
  r=mod.build_universe(self.egx,self.boubyan,self.egx33); issue=r["sourceReconciliationIssues"][0]
  self.assertEqual(issue["ticker"],"CCC"); self.assertEqual(issue["reason"],"not_matched_to_official_egx_master")
  self.assertEqual(r["publicationStatus"],"needs_reconciliation"); self.assertFalse(r["reconciliationComplete"])
  self.assertNotIn("TICKER:CCC",[x["identity"] for x in r["stocks"]])
 def test_invalid_official_master_rejected(self):
  with self.assertRaises(ValueError): mod.build_universe(dict(self.egx,stockCount=3),self.boubyan,self.egx33)
  with self.assertRaises(ValueError): mod.build_universe(dict(self.egx,stocks=[{"isin":"","ticker":"AAA"}]),self.boubyan,self.egx33)
 def test_conflicting_isin_and_ticker_quarantined(self):
  b=dict(self.boubyan,entries=[{"ticker":"BBB","egxIsin":"EGS000000001"}])
  r=mod.build_universe(self.egx,b,self.egx33)
  self.assertTrue(any(x["reason"]=="isin_ticker_conflict" for x in r["sourceReconciliationIssues"]))
if __name__=="__main__": unittest.main()
