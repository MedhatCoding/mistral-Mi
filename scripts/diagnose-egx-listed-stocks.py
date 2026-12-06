#!/usr/bin/env python3
"""Discover official EGX All Listed Securities API traffic without classifying stocks."""
from __future__ import annotations
import json
from datetime import datetime, timezone
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

BASE = "https://beta.egx.com.eg"
PAGE = BASE + "/en/listed/stocks"

def main():
    responses = []
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(locale="en-US")
        def capture(response):
            parsed = urlparse(response.url)
            if parsed.scheme != "https" or parsed.hostname != "beta.egx.com.eg" or "/api/" not in parsed.path:
                return
            item = {
                "url": response.url,
                "method": response.request.method,
                "requestBody": response.request.post_data,
                "status": response.status,
                "contentType": response.headers.get("content-type", ""),
            }
            try:
                if "json" in item["contentType"].lower():
                    body = response.json()
                    if parsed.path.endswith("/stock-info") and isinstance(body.get("data"), list):
                        rows = body["data"]
                        item["stockInfoSummary"] = {
                            "success": body.get("success"),
                            "message": body.get("message"),
                            "totalCount": body.get("totalCount"),
                            "dataCount": len(rows),
                            "uniqueIsinCount": len({x.get("isin") for x in rows if x.get("isin")}),
                            "uniqueReutersCount": len({x.get("reuters") for x in rows if x.get("reuters")}),
                            "rowFields": list(rows[0]) if rows else [],
                            "sample": rows[:5],
                        }
                        item["bodyTruncated"] = True
                    else:
                        item["body"] = body
                        item["bodyTruncated"] = False
                        if len(json.dumps(body, ensure_ascii=False)) > 50000:
                            item["body"] = {"keys": list(body) if isinstance(body, dict) else None,
                                            "excerpt": json.dumps(body, ensure_ascii=False)[:50000]}
                            item["bodyTruncated"] = True
            except Exception as exc:
                item["parseError"] = str(exc)[:300]
            responses.append(item)
        page.on("response", capture)
        response = page.goto(PAGE, wait_until="domcontentloaded", timeout=90000)
        page.wait_for_timeout(10000)
        text = page.locator("body").inner_text(timeout=15000)
        controls = page.locator("input,select,button").evaluate_all(
            "(els) => els.map(e => ({tag:e.tagName,type:e.type||null,name:e.name||null,placeholder:e.placeholder||null,value:e.value||null,text:(e.innerText||e.getAttribute('aria-label')||'').trim().slice(0,100)})).slice(0,100)"
        )
        browser.close()
    print(json.dumps({
        "schemaVersion": 1,
        "collectedAt": datetime.now(timezone.utc).isoformat(),
        "sourcePage": PAGE,
        "officialOriginOnly": True,
        "diagnosticOnly": True,
        "automaticShariahApprovalEnabled": False,
        "pageStatus": response.status if response else None,
        "pageTextExcerpt": text[:10000],
        "controls": controls,
        "apiResponses": responses,
        "notes": [
            "All Listed Securities is the official universe-discovery source; its response schema must be validated before production use.",
            "Listing or index membership does not establish Shariah compliance.",
        ],
    }, ensure_ascii=False, indent=2))

if __name__ == "__main__":
    main()
