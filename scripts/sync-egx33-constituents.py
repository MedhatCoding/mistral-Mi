#!/usr/bin/env python3
"""Collect the current EGX33 Shariah constituents from the official EGX page.

Fails closed if the page structure changes or the expected 34 securities cannot
be collected. This records index membership only; it is not a fatwa and does
not classify securities outside the index.
"""
from __future__ import annotations
import json
import re
from datetime import datetime, timezone
from pathlib import Path
from playwright.sync_api import sync_playwright

URL = "https://beta.egx.com.eg/ar/market/indices/constituents?index=EGX_SHARIAH"
OUT = Path("public/data/egx33-constituents.json")
EXPECTED_SECURITIES = 34
TICKER_RE = re.compile(r"^([A-Z0-9]+)\.CA$", re.I)
ISIN_RE = re.compile(r"^EGS[A-Z0-9]{8,}$", re.I)

def read_rows(page):
    table = page.locator("table").filter(has=page.locator("thead"))
    if table.count() != 1:
        raise RuntimeError(f"Expected exactly one constituents table, got {table.count()}")
    rows = table.locator("tbody tr")
    result = []
    for i in range(rows.count()):
        cells = [x.strip() for x in rows.nth(i).locator("td").all_text_contents()]
        cells = [re.sub(r"\\s+", " ", x) for x in cells]
        if len(cells) < 3:
            raise RuntimeError(f"Unexpected row shape: {cells!r}")
        isin, reuters, company = cells[:3]
        match = TICKER_RE.match(reuters)
        if not ISIN_RE.match(isin) or not match or not company:
            raise RuntimeError(f"Invalid constituent row: {cells!r}")
        result.append({
            "isin": isin,
            "ticker": match.group(1).upper(),
            "reutersCode": reuters.upper(),
            "companyName": company,
        })
    return result

def main():
    all_rows = []
    page_evidence = []
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(locale="ar-EG")
        response = page.goto(URL, wait_until="networkidle", timeout=90000)
        if not response or response.status != 200:
            raise RuntimeError(f"Official EGX page returned {response.status if response else 'no response'}")
        page.wait_for_timeout(6000)
        for page_no in range(1, 4):
            rows = read_rows(page)
            page_evidence.append({"page": page_no, "rows": len(rows), "firstTicker": rows[0]["ticker"] if rows else None})
            all_rows.extend(rows)
            if page_no == 1:
                # The current constituents table is paginated; navigate using its visible page control.
                candidates = page.get_by_text("2", exact=True)
                target = None
                for i in range(candidates.count()):
                    el = candidates.nth(i)
                    try:
                        if el.is_visible() and el.evaluate("(e) => e.closest('nav, [class*=pagination], ul") is not None:
                            target = el
                            break
                    except Exception:
                        continue
                if target is None:
                    # Fall back to the last visible exact "2" only if page 1/2 is shown.
                    body = page.locator("body").inner_text()
                    if "1" not in body or "2" not in body:
                        raise RuntimeError("Pagination control not found; refusing partial constituent list")
                    visible = [candidates.nth(i) for i in range(candidates.count()) if candidates.nth(i).is_visible()]
                    if not visible:
                        raise RuntimeError("Second-page control is not visible")
                    target = visible[-1]
                before = rows[0]["isin"]
                target.click()
                page.wait_for_function(
                    "(old) => { const c=document.querySelector('table tbody tr td'); return c && c.textContent.trim() !== old; }",
                    arg=before, timeout=20000
                )
                page.wait_for_timeout(1200)
                continue
            break
        browser.close()

    unique = {(r["isin"], r["ticker"]) for r in all_rows}
    if len(all_rows) != EXPECTED_SECURITIES or len(unique) != EXPECTED_SECURITIES:
        raise RuntimeError(
            f"Expected {EXPECTED_SECURITIES} distinct securities, got {len(all_rows)} rows / {len(unique)} unique"
        )
    companies = len({r["isin"] for r in all_rows})
    if companies != 33:
        raise RuntimeError(f"Expected 33 issuer ISINs and 34 securities, got {companies} issuers")
    payload = {
        "schemaVersion": 1,
        "source": URL,
        "sourceName": "Egyptian Exchange (EGX) — EGX33 Shariah current constituents",
        "collectedAt": datetime.now(timezone.utc).isoformat(),
        "membershipOnly": True,
        "isFatwa": False,
        "automaticShariahApprovalEnabled": False,
        "companyCount": companies,
        "securityCount": len(all_rows),
        "pageEvidence": page_evidence,
        "constituents": all_rows,
        "outsideIndexStatus": "not_evaluated_by_this_index",
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"output": str(OUT), "companyCount": companies, "securityCount": len(all_rows), "pageEvidence": page_evidence}, ensure_ascii=False))

if __name__ == "__main__":
    main()
