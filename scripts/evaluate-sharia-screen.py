#!/usr/bin/env python3
"""Compute a documented AAOIFI SS21-style ratio screen from verified inputs.

This tool never issues a halal/haram ruling. Every numeric input must carry
human-verified official-source evidence; missing or ambiguous data is incomplete.
"""
from __future__ import annotations
import json
import math
import re
from datetime import date
from pathlib import Path
import sys

INPUT = Path("sharia-data/verified-screening-input.json")
OUTPUT = Path("sharia-data/ratio-screen-results.json")
STOCK_UNIVERSE = Path("public/data/egx-listed-stocks.json")
STOCK_UNIVERSE_DATA = None
OFFICIAL_HOSTS = {"beta.egx.com.eg", "www.egx.com.eg", "egx.com.eg"}
FIELDS = ("interestBearingDebt", "interestTakingDeposits", "prohibitedIncome", "totalIncome", "marketCapitalization")
THRESHOLDS = {
    "interestBearingDebtPctOfMarketCap": 30.0,
    "interestTakingDepositsPctOfMarketCap": 30.0,
    "prohibitedIncomePctOfTotalIncome": 5.0,
}

def evidence_ok(evidence, allow_official_api=False):
    if not isinstance(evidence, dict):
        return False
    from urllib.parse import urlparse
    parsed = urlparse(str(evidence.get("sourceUrl", "")))
    return (
        parsed.scheme == "https"
        and parsed.hostname in OFFICIAL_HOSTS
        and bool(str(evidence.get("page", "")).strip())
        and bool(str(evidence.get("quote", "")).strip())
        and (
            evidence.get("humanVerified") is True
            or (allow_official_api and evidence.get("officialApiVerified") is True)
        )
    )

def valid_value(item, allow_official_api=False):
    if not isinstance(item, dict):
        return False
    value = item.get("value")
    return (
        isinstance(value, (int, float))
        and not isinstance(value, bool)
        and math.isfinite(value)
        and value >= 0
        and bool(str(item.get("currency", "")).strip())
        and bool(str(item.get("unit", "")).strip())
        and evidence_ok(item.get("evidence"), allow_official_api=allow_official_api)
    )

def official_market_cap_for(record):
    global STOCK_UNIVERSE_DATA
    if STOCK_UNIVERSE_DATA is None:
        if not STOCK_UNIVERSE.exists():
            return None, "official_stock_universe_missing"
        STOCK_UNIVERSE_DATA = json.loads(STOCK_UNIVERSE.read_text(encoding="utf-8"))
    ticker = str(record.get("ticker", "")).strip().upper().removesuffix(".CA")
    isin = str(record.get("isin", "")).strip().upper()
    matches = [
        row for row in STOCK_UNIVERSE_DATA.get("stocks", [])
        if (ticker and row.get("ticker") == ticker) or (isin and row.get("isin") == isin)
    ]
    if len(matches) != 1:
        return None, "official_market_cap_match_missing_or_ambiguous"
    row = matches[0]
    if row.get("marketCapitalizationFresh") is not True:
        return None, "official_market_cap_stale_or_missing"
    value = row.get("marketCapitalization")
    if not isinstance(value, (int, float)) or value <= 0:
        return None, "official_market_cap_invalid"
    currency = row.get("marketCapitalizationCurrency")
    if currency not in ("EGP", "L.E"):
        return None, "official_market_cap_currency_not_egp"
    last_trade = str(row.get("lastTradeDate") or "")
    quote = (
        f"ISIN={row.get('isin')}; Reuters={row.get('reutersCode')}; "
        f"marketCap={value}; currency=EGP; lastTradeDate={last_trade}"
    )
    return {
        "value": value,
        "currency": "EGP",
        "unit": "EGP",
        "evidence": {
            "sourceUrl": "https://beta.egx.com.eg/api/bff/egx/stock-info",
            "page": "Official EGX stock-info API row",
            "quote": quote,
            "officialApiVerified": True,
            "humanVerified": False,
            "lastTradeDate": last_trade,
        },
    }, None

def pct(numerator, denominator):
    if denominator <= 0:
        return None
    return numerator / denominator * 100.0

def evaluate_record(record):
    ticker = str(record.get("ticker", "")).strip().upper()
    base = {
        "ticker": ticker or None,
        "financialPeriodEnd": record.get("financialPeriodEnd"),
        "statementType": record.get("statementType"),
        "assessmentStatus": "incomplete",
        "ratios": {},
        "marketCapitalizationSource": None,
        "businessActivity": {"status": "pending"},
        "limitations": [],
        "finalShariahApproval": None,
    }
    if not ticker:
        base["limitations"].append("missing_ticker")
        return base
    try:
        date.fromisoformat(str(record.get("financialPeriodEnd", "")))
    except ValueError:
        base["limitations"].append("invalid_financial_period_end")
    if record.get("statementVerification") not in ("audited", "verified"):
        base["limitations"].append("financial_statement_not_verified")
    if record.get("statementType") not in ("consolidated", "standalone"):
        base["limitations"].append("statement_type_missing_or_invalid")
    if any(x in base["limitations"] for x in ("invalid_financial_period_end", "financial_statement_not_verified", "statement_type_missing_or_invalid")):
        return base
    values = dict(record.get("values", {}))
    market_cap_source = "human_verified_input"
    if not valid_value(values.get("marketCapitalization"), allow_official_api=True):
        market_cap, market_cap_error = official_market_cap_for(record)
        if market_cap:
            values["marketCapitalization"] = market_cap
            record_market_cap_date = market_cap["evidence"]["lastTradeDate"]
            base["marketCapitalizationDate"] = record_market_cap_date
            market_cap_source = "official_EGX_stock_info_API"
        elif market_cap_error:
            base["limitations"].append(market_cap_error)
    missing = [
        key for key in FIELDS
        if not valid_value(values.get(key), allow_official_api=(key == "marketCapitalization"))
    ]
    if missing:
        base["limitations"].append("missing_or_unverified_values:" + ",".join(missing))
        return base
    currencies = {values[key]["currency"].upper() for key in FIELDS}
    units = {values[key]["unit"].lower() for key in FIELDS}
    if len(currencies) != 1 or len(units) != 1:
        base["limitations"].append("currency_or_unit_mismatch")
        return base
    market_cap_date = record.get("marketCapitalizationDate") or base.get("marketCapitalizationDate")
    try:
        date.fromisoformat(str(market_cap_date))
    except ValueError:
        base["limitations"].append("invalid_market_capitalization_date")
        return base
    debt = values["interestBearingDebt"]["value"]
    deposits = values["interestTakingDeposits"]["value"]
    prohibited = values["prohibitedIncome"]["value"]
    total_income = values["totalIncome"]["value"]
    market_cap = values["marketCapitalization"]["value"]
    if market_cap <= 0 or total_income <= 0:
        base["limitations"].append("non_positive_denominator")
        return base
    ratios = {
        "interestBearingDebtPctOfMarketCap": pct(debt, market_cap),
        "interestTakingDepositsPctOfMarketCap": pct(deposits, market_cap),
        "prohibitedIncomePctOfTotalIncome": pct(prohibited, total_income),
    }
    base["marketCapitalizationSource"] = market_cap_source
    base["ratios"] = {
        key: {"value": round(value, 6), "limit": THRESHOLDS[key], "passesNumericThreshold": value <= THRESHOLDS[key]}
        for key, value in ratios.items()
    }
    activity = record.get("businessActivity", {})
    activity_status = activity.get("reviewStatus")
    if activity_status == "reviewed_permissible" and evidence_ok(activity.get("evidence")):
        base["businessActivity"] = {"status": "reviewed_permissible", "evidence": activity["evidence"]}
    elif activity_status == "prohibited" and evidence_ok(activity.get("evidence")):
        base["businessActivity"] = {"status": "prohibited", "evidence": activity["evidence"]}
    else:
        base["businessActivity"] = {"status": "pending"}
        base["limitations"].append("business_activity_review_missing")
    all_ratios_pass = all(x["passesNumericThreshold"] for x in base["ratios"].values())
    any_ratio_fail = any(not x["passesNumericThreshold"] for x in base["ratios"].values())
    if any_ratio_fail or base["businessActivity"]["status"] == "prohibited":
        base["assessmentStatus"] = "screen_failed"
    elif all_ratios_pass and base["businessActivity"]["status"] == "reviewed_permissible" and not base["limitations"]:
        base["assessmentStatus"] = "screen_passes_numeric_and_documented_activity_review"
        base["limitations"].append("requires_independent_sharia_scholar_review")
    else:
        base["assessmentStatus"] = "incomplete"
    return base

def main():
    if not INPUT.exists():
        raise SystemExit(f"Missing verified screening input: {INPUT}")
    source = json.loads(INPUT.read_text(encoding="utf-8"))
    records = [evaluate_record(x) for x in source.get("records", [])]
    result = {
        "schemaVersion": 1,
        "generatedAt": __import__("datetime").datetime.now(__import__("datetime").timezone.utc).isoformat(),
        "methodology": "AAOIFI Sharia Standard No. 21, items 3/4/1-3/4/5; ratio screen only",
        "thresholds": THRESHOLDS,
        "recordsProcessed": len(records),
        "records": records,
        "automaticShariahApprovalEnabled": False,
        "fatwaIssued": False,
        "policyNotes": [
            "The standard refers to the last budget or verified financial position (item 3/4/5).",
            "No 12-quarter average market-cap rule is added by this implementation.",
            "The result is a screening aid, not a fatwa or final Shariah certification.",
        ],
    }
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Records evaluated: {len(records)}")
    print(f"Screen passes requiring scholar review: {sum(x['assessmentStatus'] == 'screen_passes_numeric_and_documented_activity_review' for x in records)}")
    print(f"Screen failed: {sum(x['assessmentStatus'] == 'screen_failed' for x in records)}")
    print(f"Incomplete: {sum(x['assessmentStatus'] == 'incomplete' for x in records)}")

if __name__ == "__main__":
    main()
