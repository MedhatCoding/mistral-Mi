#!/usr/bin/env python3
"""Build the EGX security master and reconcile external Sharia references.

Only securities in stocks are emitted. Unmatched external rows are quarantined.
"""
from __future__ import annotations
import argparse, json, re
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EGX_FILE = ROOT / "public/data/egx-listed-stocks.json"
BOUBYAN_FILE = ROOT / "public/data/boubyan-sharia-universe.json"
EGX33_FILE = ROOT / "public/data/egx33-constituents.json"
OUTPUT = ROOT / "public/data/egx-sharia-universe.json"

def load(path):
    if not path.exists(): raise FileNotFoundError(f"Required source snapshot is missing: {path}")
    return json.loads(path.read_text(encoding="utf-8"))

def isin_of(value):
    value = str(value or "").strip().upper()
    return value if re.fullmatch(r"EGS[A-Z0-9]{8,}", value) else None

def ticker_of(value):
    return str(value or "").strip().upper().removesuffix(".CA")

def build_universe(egx, boubyan, egx33, previous=None, collected_at=None):
    official = egx.get("stocks", [])
    if not isinstance(official, list) or not official: raise ValueError("Official EGX master is empty or invalid")
    if egx.get("stockCount") != len(official) or egx.get("uniqueIsinCount") != len(official):
        raise ValueError("Official EGX master count/ISIN coverage is inconsistent")
    by_isin, by_ticker = {}, {}
    for row in official:
        isin, ticker = isin_of(row.get("isin")), ticker_of(row.get("ticker"))
        if not isin or not ticker: raise ValueError("Official EGX security must have a valid ISIN and ticker")
        if isin in by_isin: raise ValueError(f"Duplicate official EGX ISIN: {isin}")
        if ticker in by_ticker: raise ValueError(f"Duplicate official EGX ticker: {ticker}")
        item = {"identity":"ISIN:"+isin,"isin":isin,"ticker":ticker,"reutersCode":row.get("reutersCode"),
            "companyName":row.get("companyName"),"companyNameArabic":row.get("companyNameArabic"),
            "egxListed":True,"boubyanListed":False,"egx33Member":False,"sourceMembership":[]}
        by_isin[isin], by_ticker[ticker] = item, item
    issues = []
    def resolve(source, row, isin_field):
        isin, ticker = isin_of(row.get(isin_field)), ticker_of(row.get("ticker"))
        match = by_isin.get(isin) if isin else by_ticker.get(ticker)
        if match and isin and ticker and match["ticker"] != ticker:
            issues.append({"source":source,"ticker":ticker,"isin":isin,"reason":"isin_ticker_conflict",
                "detail":"ISIN exists in EGX master but ticker differs; manual review required."})
            return None
        return match
    boubyan_entries, egx33_entries = boubyan.get("entries",[]), egx33.get("constituents",[])
    if not isinstance(boubyan_entries,list) or not boubyan_entries: raise ValueError("Boubyan reference snapshot is empty or invalid")
    if not isinstance(egx33_entries,list) or not egx33_entries: raise ValueError("EGX33 reference snapshot is empty or invalid")
    matched_boubyan, matched_egx33 = set(), set()
    for row in boubyan_entries:
        match = resolve("Boubyan Capital",row,"egxIsin")
        if not match:
            issues.append({"source":"Boubyan Capital","ticker":ticker_of(row.get("ticker")) or None,
                "isin":isin_of(row.get("egxIsin")),"companyName":row.get("boubyanCompanyName") or row.get("companyName"),
                "companyNameArabic":row.get("boubyanCompanyNameArabic"),"sourceIssueDate":boubyan.get("issueDate"),
                "sourcePeriod":boubyan.get("period"),"sourceUrl":boubyan.get("sourceUrl"),
                "sourceAvailabilityStatement":row.get("boubyanEgxAvailability"),
                "reason":"not_matched_to_official_egx_master",
                "detail":"Not present in the official EGX master snapshot. Listing status is not inferred; verify ISIN, instrument type, aliases and register coverage."})
            continue
        matched_boubyan.add(match["isin"]); match["boubyanListed"]=True
        match["boubyanIssueDate"]=boubyan.get("issueDate"); match["boubyanPeriod"]=boubyan.get("period")
        match["boubyanSourceUrl"]=boubyan.get("sourceUrl")
        match["boubyanOperatingAccordingToShariahProvisions"]=row.get("operatesAccordingToShariahProvisions")
        match["boubyanNewEntrant"]=bool(row.get("newEntrant"))
        match["boubyanCompanyName"]=row.get("boubyanCompanyName")
        match["boubyanCompanyNameArabic"]=row.get("boubyanCompanyNameArabic")
        match["boubyanEgxAvailability"]=row.get("boubyanEgxAvailability")
        match["sourceMembership"].append("Boubyan Capital")
    for row in egx33_entries:
        match = resolve("EGX33",row,"isin")
        if not match:
            issues.append({"source":"EGX33","ticker":ticker_of(row.get("ticker")) or None,"isin":isin_of(row.get("isin")),
                "companyName":row.get("companyName"),"sourceCollectedAt":egx33.get("collectedAt"),
                "sourceUrl":egx33.get("source") or egx33.get("apiSource"),
                "reason":"not_matched_to_official_egx_master",
                "detail":"EGX33 constituent cannot be tied to the current official EGX master by ISIN; quarantined pending reconciliation."})
            continue
        matched_egx33.add(match["isin"]); match["egx33Member"]=True
        match["egx33CollectedAt"]=egx33.get("collectedAt")
        match["egx33SourceUrl"]=egx33.get("source") or egx33.get("apiSource")
        match["sourceMembership"].append("EGX33")
    rows=sorted(by_isin.values(),key=lambda x:(x["ticker"],x["isin"]))
    for row in rows:
        row["referenceStatus"]="both_sources" if row["boubyanListed"] and row["egx33Member"] else "boubyan_only" if row["boubyanListed"] else "egx33_only" if row["egx33Member"] else "neither_reference"
        row["egxStockInfoFeedMatched"]=True; row["requiresIdentityReview"]=False
    old={x["identity"]:x for x in (previous or {}).get("stocks",[]) if x.get("identity")}
    new={x["identity"]:x for x in rows}
    changes={}
    for source,field in (("boubyan","boubyanListed"),("egx33","egx33Member"),("egx_market","egxListed")):
        before={k for k,v in old.items() if v.get(field)}; after={k for k,v in new.items() if v.get(field)}
        changes[source]={"added":sorted(after-before),"removed":sorted(before-after)}
    reconciliation_complete=not issues
    old_combined={k for k,v in old.items() if v.get("boubyanListed") or v.get("egx33Member")}
    new_combined={k for k,v in new.items() if v.get("boubyanListed") or v.get("egx33Member")}
    changes["newly_in_combined_reference"]=sorted(new_combined-old_combined)
    changes["no_longer_in_combined_reference"]=sorted(old_combined-new_combined)
    return {"schemaVersion":2,"generatedAt":collected_at or datetime.now(timezone.utc).isoformat(),
        "publicationStatus":"complete" if reconciliation_complete else "needs_reconciliation",
        "reconciliationComplete":reconciliation_complete,
        "purpose":"Official EGX-listed security master with independent external Sharia reference memberships; not an independent Sharia ruling.",
        "masterDefinition":"stocks contains only securities in the official EGX stock-info master, keyed by ISIN. Unmatched external references are never synthetic securities.",
        "sources":{"egxMarket":{"url":egx.get("sourceApi"),"page":egx.get("sourcePage"),"collectedAt":egx.get("collectedAt"),"count":len(rows),"reportedCount":egx.get("stockCount")},
            "boubyan":{"url":boubyan.get("sourceUrl"),"issueDate":boubyan.get("issueDate"),"period":boubyan.get("period"),"count":len(boubyan_entries)},
            "egx33":{"url":egx33.get("apiSource") or egx33.get("source"),"collectedAt":egx33.get("collectedAt"),"count":len(egx33_entries)}},
        "counts":{"totalUniqueSecurities":len(rows),"egxListed":len(rows),"boubyanReferenceEntries":len(boubyan_entries),
            "boubyanListed":len(matched_boubyan),"egx33ReferenceEntries":len(egx33_entries),"egx33Members":len(matched_egx33),
            "inBothSources":sum(x["boubyanListed"] and x["egx33Member"] for x in rows),
            "boubyanOnly":sum(x["boubyanListed"] and not x["egx33Member"] for x in rows),
            "egx33Only":sum(x["egx33Member"] and not x["boubyanListed"] for x in rows),
            "unmatchedSourceIdentities":len(issues),
            "unmatchedBoubyanReferences":sum(x["source"]=="Boubyan Capital" for x in issues),
            "unmatchedEGX33References":sum(x["source"]=="EGX33" for x in issues)},
        "changeDetection":{"baselineAvailable":previous is not None,"changes":changes,
            "note":"Only securities resolved to an official EGX ISIN are counted. Unmatched references remain in the issue queue."},
        "classificationPolicy":{"referenceListsAreAcceptedAsExternalShariahSources":True,
            "boubyanMembershipIsRecognizedAsBoubyanReference":True,"egx33MembershipIsRecognizedAsEgx33Reference":True,
            "boubyanAndEgx33AreEquivalent":False,"absenceFromBothListsMeansNonCompliant":False,
            "automaticFatwaIssuedByApplication":False,"automaticIndependentShariahRulingEnabled":False,
            "manualReviewRequiredForUnmatchedIdentity":True,"officialEGXMasterIsTheOnlyListingUniverse":True},
        "sourceReconciliationIssues":issues,"stocks":rows}

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--require-complete",action="store_true")
    args=parser.parse_args()
    egx,boubyan,egx33=load(EGX_FILE),load(BOUBYAN_FILE),load(EGX33_FILE)
    previous=json.loads(OUTPUT.read_text(encoding="utf-8")) if OUTPUT.exists() else None
    result=build_universe(egx,boubyan,egx33,previous=previous)
    OUTPUT.parent.mkdir(parents=True,exist_ok=True)
    OUTPUT.write_text(json.dumps(result,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print(json.dumps({"output":str(OUTPUT),**result["counts"],"publicationStatus":result["publicationStatus"]},ensure_ascii=False))
    if args.require_complete and not result["reconciliationComplete"]:
        raise SystemExit("Refusing to publish a complete snapshot: unresolved external reference identities remain.")

if __name__=="__main__": main()
