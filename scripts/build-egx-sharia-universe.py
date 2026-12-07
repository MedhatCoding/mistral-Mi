#!/usr/bin/env python3
"""Build a unified EGX universe with separate Boubyan-list and EGX33 provenance.

The union is a discovery/watchlist universe, not a new Sharia ruling. Source
membership is retained independently and every change is auditable.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EGX_FILE = ROOT / "public/data/egx-listed-stocks.json"
BOUBYAN_FILE = ROOT / "public/data/boubyan-sharia-universe.json"
EGX33_FILE = ROOT / "public/data/egx33-constituents.json"
OUTPUT = ROOT / "public/data/egx-sharia-universe.json"


def load(path: Path):
    if not path.exists():
        raise FileNotFoundError(f"Required source snapshot is missing: {path}")
    return json.loads(path.read_text(encoding="utf-8"))


def key_for(row):
    isin = str(row.get("isin") or row.get("egxIsin") or "").strip().upper()
    if isin:
        return "ISIN:" + isin
    ticker = str(row.get("ticker") or "").strip().upper()
    return "TICKER:" + ticker if ticker else None


def build_universe(egx, boubyan, egx33, previous=None, collected_at=None):
    stocks = {}
    for row in egx.get("stocks", []):
        key = key_for(row)
        if not key:
            raise ValueError("EGX listed stock has neither ISIN nor ticker")
        if key in stocks:
            raise ValueError(f"Duplicate EGX security identity: {key}")
        stocks[key] = {
            "identity": key, "isin": row.get("isin"), "ticker": row.get("ticker"),
            "reutersCode": row.get("reutersCode"), "companyName": row.get("companyName"),
            "companyNameArabic": row.get("companyNameArabic"),
            "egxListed": True, "boubyanListed": False, "egx33Member": False,
            "sourceMembership": [],
        }

    # Keep source-list rows even when EGX's current stock-info endpoint cannot match them.
    for row in boubyan.get("entries", []):
        key = key_for(row)
        if not key:
            raise ValueError("Boubyan row has neither a matched ISIN nor ticker")
        item = stocks.setdefault(key, {
            "identity": key, "isin": row.get("egxIsin"), "ticker": row.get("ticker"),
            "reutersCode": None, "companyName": row.get("egxCompanyName"),
            "companyNameArabic": None, "egxListed": False, "boubyanListed": False,
            "egx33Member": False, "sourceMembership": [],
        })
        item["boubyanListed"] = True
        item["boubyanIssueDate"] = boubyan.get("issueDate")
        item["boubyanPeriod"] = boubyan.get("period")
        item["boubyanSourceUrl"] = boubyan.get("sourceUrl")
        item["boubyanOperatingAccordingToShariahProvisions"] = row.get("operatesAccordingToShariahProvisions")
        item["boubyanNewEntrant"] = bool(row.get("newEntrant"))
        if row.get("boubyanCompanyName"):
            item["boubyanCompanyName"] = row["boubyanCompanyName"]
        if row.get("boubyanCompanyNameArabic"):
            item["boubyanCompanyNameArabic"] = row["boubyanCompanyNameArabic"]
        if row.get("boubyanEgxAvailability"):
            item["boubyanEgxAvailability"] = row["boubyanEgxAvailability"]
        if row.get("egxFeedMatchStatus"):
            item["egxFeedMatchStatus"] = row["egxFeedMatchStatus"]
        if "Boubyan Capital" not in item["sourceMembership"]:
            item["sourceMembership"].append("Boubyan Capital")

    for row in egx33.get("constituents", []):
        key = key_for(row)
        if not key:
            raise ValueError("EGX33 row has neither ISIN nor ticker")
        item = stocks.setdefault(key, {
            "identity": key, "isin": row.get("isin"), "ticker": row.get("ticker"),
            "reutersCode": row.get("reutersCode"), "companyName": row.get("companyName"),
            "companyNameArabic": None, "egxListed": False, "boubyanListed": False,
            "egx33Member": False, "sourceMembership": [],
        })
        item["egx33Member"] = True
        item["egx33CollectedAt"] = egx33.get("collectedAt")
        item["egx33SourceUrl"] = egx33.get("source")
        if "EGX33" not in item["sourceMembership"]:
            item["sourceMembership"].append("EGX33")

    rows = sorted(stocks.values(), key=lambda x: (str(x.get("ticker") or ""), x["identity"]))
    for row in rows:
        if row["boubyanListed"] and row["egx33Member"]:
            row["referenceStatus"] = "both_sources"
        elif row["boubyanListed"]:
            row["referenceStatus"] = "boubyan_only"
        elif row["egx33Member"]:
            row["referenceStatus"] = "egx33_only"
        else:
            row["referenceStatus"] = "neither_reference"
        row["egxStockInfoFeedMatched"] = bool(row.get("egxListed"))
        row["requiresIdentityReview"] = bool(row.get("boubyanListed") and not row.get("isin"))
        if row["requiresIdentityReview"]:
            row["identityReviewReason"] = "No ISIN/ticker identity match in the current EGX stock-info feed; this is not evidence of delisting. Boubyan Q3 2026 explicitly includes the company in its list of securities available for trading on EGX."

    old = {x["identity"]: x for x in (previous or {}).get("stocks", []) if x.get("identity")}
    new = {x["identity"]: x for x in rows}
    def source_set(items, field):
        return {k for k, v in items.items() if v.get(field)}
    changes = {}
    for source, field in (("boubyan", "boubyanListed"), ("egx33", "egx33Member"), ("egx_market", "egxListed")):
        before, after = source_set(old, field), source_set(new, field)
        changes[source] = {
            "added": sorted(after - before),
            "removed": sorted(before - after),
        }
    changes["newly_in_combined_reference"] = sorted(
        k for k, v in new.items() if (v.get("boubyanListed") or v.get("egx33Member"))
        and not ((old.get(k) or {}).get("boubyanListed") or (old.get(k) or {}).get("egx33Member"))
    )
    changes["no_longer_in_combined_reference"] = sorted(
        k for k, v in old.items() if (v.get("boubyanListed") or v.get("egx33Member"))
        and not ((new.get(k) or {}).get("boubyanListed") or (new.get(k) or {}).get("egx33Member"))
    )
    return {
        "schemaVersion": 1,
        "generatedAt": collected_at or datetime.now(timezone.utc).isoformat(),
        "purpose": "Unified discovery universe and source-membership monitor; not an independent Sharia ruling.",
        "egxListedFieldDefinition": "egxListed means the security matched the current EGX stock-info API snapshot. False means feed-unmatched only; it does not mean unlisted or delisted. Boubyan Q3 2026 separately identifies its listed companies as available for trading on EGX.",
        "sources": {
            "egxMarket": {"url": egx.get("sourceApi"), "collectedAt": egx.get("collectedAt"), "count": egx.get("stockCount")},
            "boubyan": {"url": boubyan.get("sourceUrl"), "issueDate": boubyan.get("issueDate"), "period": boubyan.get("period"), "count": boubyan.get("totalCompanies")},
            "egx33": {"url": egx33.get("apiSource") or egx33.get("source"), "collectedAt": egx33.get("collectedAt"), "count": egx33.get("securityCount")},
        },
        "counts": {
            "totalUniqueSecurities": len(rows),
            "egxListed": sum(x["egxListed"] for x in rows),
            "boubyanListed": sum(x["boubyanListed"] for x in rows),
            "egx33Members": sum(x["egx33Member"] for x in rows),
            "inBothSources": sum(x["boubyanListed"] and x["egx33Member"] for x in rows),
            "boubyanOnly": sum(x["boubyanListed"] and not x["egx33Member"] for x in rows),
            "egx33Only": sum(x["egx33Member"] and not x["boubyanListed"] for x in rows),
            "unmatchedSourceIdentities": sum(x["requiresIdentityReview"] for x in rows),
            "boubyanEntriesUnmatchedInEgxStockInfoFeed": sum(x["boubyanListed"] and not x.get("egxStockInfoFeedMatched") for x in rows),
            "boubyanEntriesListedAsAvailableForTradingBySource": sum(x["boubyanListed"] and x.get("boubyanEgxAvailability") == "available_for_trading_per_boubyan_q3_2026" for x in rows),
        },
        "changeDetection": {
            "baselineAvailable": previous is not None,
            "changes": changes,
            "note": "Source changes are detected separately. EGX33 membership alone is not treated as Boubyan certification; neither source is a permanent guarantee.",
        },
        "classificationPolicy": {
            "referenceListsAreAcceptedAsExternalShariahSources": True,
            "boubyanMembershipIsRecognizedAsBoubyanReference": True,
            "egx33MembershipIsRecognizedAsEgx33Reference": True,
            "boubyanAndEgx33AreEquivalent": False,
            "absenceFromBothListsMeansNonCompliant": False,
            "automaticFatwaIssuedByApplication": False,
            "automaticIndependentShariahRulingEnabled": False,
            "manualReviewRequiredForUnmatchedIdentity": True,
            "egxListedFieldMeansMatchedInCurrentEgxStockInfoFeedNotAnAuthoritativeDelistingDecision": True,
            "boubyanQ3_2026AvailabilityStatementIsPreservedSeparately": True,
        },
        "stocks": rows,
    }


def main():
    egx, boubyan, egx33 = load(EGX_FILE), load(BOUBYAN_FILE), load(EGX33_FILE)
    previous = json.loads(OUTPUT.read_text(encoding="utf-8")) if OUTPUT.exists() else None
    result = build_universe(egx, boubyan, egx33, previous=previous)
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"output": str(OUTPUT), **result["counts"], "changeDetection": result["changeDetection"]}, ensure_ascii=False))


if __name__ == "__main__":
    main()
