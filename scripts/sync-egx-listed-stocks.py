#!/usr/bin/env python3
"""Sync the complete EGX listed-equity universe from the official stock-info API."""
from __future__ import annotations
import json
from datetime import date, datetime, timezone
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

BASE = "https://beta.egx.com.eg"
PAGE = BASE + "/en/listed/stocks"
STOCK_API = BASE + "/api/bff/egx/stock-info"
CATEGORY_API = BASE + "/api/bff/egx/stock-categories"
INDEX_FILE = Path("public/data/egx33-constituents.json")
OUTPUT = Path("public/data/egx-listed-stocks.json")

def category_memberships(payload):
    data = payload.get("data", {}) if isinstance(payload, dict) else {}
    result = {}
    for category in ("categoryA", "categoryB", "categoryC", "categoryD", "shortSelling", "sme"):
        for row in data.get(category, []) or []:
            isin = row.get("symboL_CODE")
            if isin:
                result.setdefault(isin, []).append(category)
    return result

def normalize_universe(stock_payload, category_payload, index_snapshot, collected_at=None):
    if not isinstance(stock_payload, dict) or stock_payload.get("success") is not True:
        raise ValueError("EGX stock-info response success flag is not true")
    rows = stock_payload.get("data")
    total = stock_payload.get("totalCount")
    if not isinstance(rows, list) or not isinstance(total, int) or total != len(rows):
        raise ValueError("EGX stock-info response count does not match its data array")
    isin_values = [str(row.get("isin", "")).strip().upper() for row in rows]
    reuters_values = [str(row.get("reuters", "")).strip().upper() for row in rows]
    if any(not x.startswith("EGS") for x in isin_values):
        raise ValueError("EGX stock-info contains an invalid or missing ISIN")
    if any(not x or x == ".CA" for x in reuters_values):
        raise ValueError("EGX stock-info contains an invalid or missing Reuters code")
    if len(set(isin_values)) != len(rows) or len(set(reuters_values)) != len(rows):
        raise ValueError("Duplicate ISIN or Reuters code in official EGX stock universe")
    index_isins = {
        str(item.get("isin", "")).strip().upper()
        for item in index_snapshot.get("constituents", [])
        if item.get("isin")
    }
    memberships = category_memberships(category_payload)
    stocks = []
    for row in rows:
        isin = str(row["isin"]).strip().upper()
        reuters = str(row["reuters"]).strip().upper()
        trade_date = str(row.get("lasT_TRADE_DATE") or "")[:10]
        try:
            parsed_trade_date = date.fromisoformat(trade_date)
            trade_age_days = (date.today() - parsed_trade_date).days
        except ValueError:
            trade_age_days = None
        in_index = isin in index_isins
        market_cap = row.get("markeT_CAP")
        stocks.append({
            "isin": isin,
            "ticker": reuters.removesuffix(".CA"),
            "reutersCode": reuters,
            "companyName": row.get("name"),
            "companyNameArabic": row.get("namE_A"),
            "listingDate": row.get("listinG_DATE"),
            "listedShares": row.get("listeD_SHARES"),
            "lastTradeDate": trade_date or None,
            "lastTradeAgeCalendarDays": trade_age_days,
            "lastPrice": row.get("lasT_CP"),
            "marketCapitalization": market_cap,
            "marketCapitalizationCurrency": "EGP" if row.get("curr") == "L.E" else row.get("curr"),
            "marketCapitalizationFresh": trade_age_days is not None and 0 <= trade_age_days <= 7 and isinstance(market_cap, (int, float)) and market_cap > 0,
            "sector": row.get("sector"),
            "sectorArabic": row.get("sectoR_A"),
            "securitySchedule": row.get("schedule"),
            "categoryMemberships": sorted(memberships.get(isin, [])),
            "isEGX33Member": in_index,
            "outsideEGX33Status": None if in_index else "not_assessed_by_EGX33",
            "sourceShariahFlag": row.get("shariah"),
        })
    count_in_index = sum(1 for x in stocks if x["isEGX33Member"])
    return {
        "schemaVersion": 1,
        "source": "Egyptian Exchange official All Listed Securities stock-info API",
        "sourcePage": PAGE,
        "sourceApi": STOCK_API,
        "categorySourceApi": CATEGORY_API,
        "collectedAt": collected_at or datetime.now(timezone.utc).isoformat(),
        "universeType": "listed_equities",
        "stockCount": len(stocks),
        "uniqueIsinCount": len({x["isin"] for x in stocks}),
        "uniqueReutersCodeCount": len({x["reutersCode"] for x in stocks}),
        "apiReportedTotalCount": total,
        "apiResponseRowCount": len(rows),
        "apiCoverageVerified": total == len(rows),
        "apiCoverageVerification": "The official stock-info response reported totalCount equal to the returned data row count; sync fails closed if these diverge.",
        "egx33SecurityMatches": count_in_index,
        "outsideEGX33Count": len(stocks) - count_in_index,
        "outsideIndexMeansNonCompliant": False,
        "automaticShariahApprovalEnabled": False,
        "shariahClassificationPolicy": "EGX33 membership is recorded as index membership only; all other stocks remain not assessed by EGX33 and require independent screening.",
        "stocks": stocks,
    }

def main():
    captured = {}
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(locale="en-US")
        def capture(response):
            url = response.url.split("?")[0]
            if url not in (STOCK_API, CATEGORY_API) or response.request.method != "GET":
                return
            if response.status != 200:
                raise RuntimeError(f"Official EGX API returned HTTP {response.status}: {url}")
            captured[url] = response.json()
        page.on("response", capture)
        response = page.goto(PAGE, wait_until="domcontentloaded", timeout=90000)
        if not response or response.status != 200:
            raise RuntimeError("Official EGX All Listed Securities page did not load")
        page.wait_for_timeout(9000)
        browser.close()
    if STOCK_API not in captured or CATEGORY_API not in captured:
        raise RuntimeError(f"Missing official EGX API responses: {list(captured)}")
    if not INDEX_FILE.exists():
        raise RuntimeError("Official EGX33 snapshot is missing; cannot distinguish index membership")
    index_snapshot = json.loads(INDEX_FILE.read_text(encoding="utf-8"))
    result = normalize_universe(captured[STOCK_API], captured[CATEGORY_API], index_snapshot)
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Official EGX listed equity records: {result['stockCount']}")
    print(f"Unique ISINs: {result['uniqueIsinCount']}")
    print(f"Matched EGX33 securities: {result['egx33SecurityMatches']}")
    print(f"Outside EGX33, not assessed by index: {result['outsideEGX33Count']}")

if __name__ == "__main__":
    main()
