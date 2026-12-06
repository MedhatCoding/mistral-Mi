#!/usr/bin/env python3
"""Sync EGX33 Shariah constituents from EGX's own JSON endpoint.

This records index membership and the exchange's source flag only. It is not
a fatwa, a financial screen, or an automatic Shariah approval.
"""
from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

PAGE_URL = "https://beta.egx.com.eg/ar/market/indices/constituents?index=EGX_SHARIAH"
API_PATH = "/api/bff/egx/index-constituents?indexName=EGX_SHARIAH"
API_URL = "https://beta.egx.com.eg" + API_PATH
OUT = Path("public/data/egx33-constituents.json")
EXPECTED_SECURITIES = 34
TICKER_RE = re.compile(r"^([A-Z0-9]+)\.CA$", re.I)
ISIN_RE = re.compile(r"^EGS[A-Z0-9]{8,}$", re.I)


def normalize_payload(payload: dict[str, Any]) -> list[dict[str, str]]:
    """Validate the official response and return stable, display-ready rows."""
    if payload.get("success") is not True:
        raise ValueError(f"EGX API did not report success: {payload.get('message')!r}")
    data = payload.get("data")
    if not isinstance(data, list):
        raise ValueError("EGX API data field is not an array")
    total = payload.get("totalCount")
    if total != len(data):
        raise ValueError(f"EGX totalCount mismatch: totalCount={total!r}, data={len(data)}")
    if len(data) != EXPECTED_SECURITIES:
        raise ValueError(f"Expected {EXPECTED_SECURITIES} securities, received {len(data)}")

    rows: list[dict[str, str]] = []
    seen: set[tuple[str, str]] = set()
    for item in data:
        if not isinstance(item, dict):
            raise ValueError("EGX API contains a non-object constituent")
        isin = str(item.get("isin") or "").strip().upper()
        reuters = str(item.get("reuters") or "").strip().upper()
        name = str(item.get("namE_A") or item.get("name") or "").strip()
        ticker_match = TICKER_RE.fullmatch(reuters)
        if not ISIN_RE.fullmatch(isin) or not ticker_match or not name:
            raise ValueError(f"Invalid official constituent row: {item!r}")
        if item.get("shariah") != "Y":
            raise ValueError(f"Unexpected EGX Shariah source flag for {reuters}: {item.get('shariah')!r}")
        key = (isin, reuters)
        if key in seen:
            raise ValueError(f"Duplicate security in EGX response: {key!r}")
        seen.add(key)
        rows.append({
            "isin": isin,
            "ticker": ticker_match.group(1),
            "reutersCode": reuters,
            "companyName": name,
            "egxShariahFlag": "Y",
        })

    if len({row["isin"] for row in rows}) != len(rows):
        raise ValueError("Duplicate ISIN values found in the official response")
    return rows


def read_dom_rows(page) -> list[tuple[str, str]]:
    tables = page.locator("table")
    matching = []
    for i in range(tables.count()):
        table = tables.nth(i)
        headers = [re.sub(r"\s+", " ", x).strip() for x in table.locator("thead th").all_text_contents()]
        if len(headers) >= 3 and "ISIN" in headers[0] and ("Reuters" in headers[1] or "رويترز" in headers[1]):
            matching.append(table)
    if len(matching) != 1:
        raise RuntimeError(f"Expected one official constituents table, found {len(matching)}")
    rows = matching[0].locator("tbody tr")
    found: list[tuple[str, str]] = []
    for i in range(rows.count()):
        cells = [re.sub(r"\s+", " ", x).strip() for x in rows.nth(i).locator("td").all_text_contents()]
        if len(cells) < 3:
            raise RuntimeError(f"Unexpected DOM table row: {cells!r}")
        isin, reuters = cells[0].upper(), cells[1].upper()
        if not ISIN_RE.fullmatch(isin) or not TICKER_RE.fullmatch(reuters):
            raise RuntimeError(f"Invalid DOM constituent row: {cells!r}")
        found.append((isin, reuters))
    if not found:
        raise RuntimeError("Official EGX constituents table is empty")
    return found


def main() -> None:
    # Import lazily so payload validation can be unit-tested without a browser.
    from playwright.sync_api import sync_playwright

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(locale="ar-EG")
        api_responses = []\n\n        def capture_api_response(api_response):\n            if api_response.url.split("?")[0] == API_URL.split("?")[0]:\n                try:\n                    body = api_response.json()\n                except Exception as exc:\n                    body = {"parseError": str(exc), "rawBody": api_response.text()[:2000]}\n                api_responses.append({\n                    "status": api_response.status,\n                    "contentType": api_response.headers.get("content-type", ""),\n                    "body": body,\n                })\n\n        # Capture the exact XHR/fetch response initiated by EGX itself.\n        page.on("response", capture_api_response)\n        response = page.goto(PAGE_URL, wait_until="networkidle", timeout=90000)
        if not response or response.status != 200:
            raise RuntimeError(f"Official EGX page returned {response.status if response else 'no response'}")
        page.wait_for_timeout(2500)

        if not api_responses:
            page.wait_for_timeout(5000)
        if not api_responses:
            raise RuntimeError("EGX page did not issue the official index-constituents API request")
        result = api_responses[-1]
        if result["status"] != 200 or "application/json" not in result["contentType"]:
            raise RuntimeError(f"Official EGX API failed: HTTP {result['status']} {result['contentType']}: {result['body']!r}")
        constituents = normalize_payload(result["body"])

        dom_rows = read_dom_rows(page)
        api_keys = {(row["isin"], row["reutersCode"]) for row in constituents}
        if not set(dom_rows).issubset(api_keys):
            missing = sorted(set(dom_rows) - api_keys)
            raise RuntimeError(f"API response does not cover the visible official EGX table rows: {missing!r}")
        browser.close()

    payload = {
        "schemaVersion": 2,
        "source": PAGE_URL,
        "apiSource": API_URL,
        "sourceName": "Egyptian Exchange (EGX) — official EGX_SHARIAH constituents API",
        "collectedAt": datetime.now(timezone.utc).isoformat(),
        "membershipOnly": True,
        "isFatwa": False,
        "automaticShariahApprovalEnabled": False,
        "officialEgxShariahFlagMeaning": "Source classification flag from EGX only; not an independent fatwa or financial-ratio review.",
        "securityCount": len(constituents),
        "distinctIsinCount": len({row["isin"] for row in constituents}),
        "pageEvidence": {
            "apiTotalCount": len(constituents),
            "apiRows": len(constituents),
            "visibleDomRowsVerified": len(dom_rows),
            "domRowsAreSubsetOfApi": True,
        },
        "constituents": constituents,
        "outsideIndexStatus": "not_evaluated_by_this_index",
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({
        "output": str(OUT),
        "securityCount": payload["securityCount"],
        "distinctIsinCount": payload["distinctIsinCount"],
        "visibleDomRowsVerified": len(dom_rows),
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()
