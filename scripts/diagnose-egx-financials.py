#!/usr/bin/env python3
"""Capture the real official EGX financials-tab API traffic in Chromium.

Discovery only: no filing is treated as financial evidence until its schema,
attachment and company/period metadata have been validated.
"""
from __future__ import annotations
import json
from datetime import datetime, timezone
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

BASE = "https://beta.egx.com.eg"
PAGES = [
    BASE + "/ar/media-center?tab=financials",
    BASE + "/en/media-center?tab=financials",
]
MAX_BODY = 40000

def main():
    reports = []
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(locale="ar-EG")
        captured = []

        def on_response(response):
            parsed = urlparse(response.url)
            if parsed.scheme != "https" or parsed.hostname != "beta.egx.com.eg":
                return
            if "/api/" not in parsed.path:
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
                    payload = response.json()
                    item["body"] = payload
                    item["bodyTruncated"] = False
                    if len(json.dumps(payload, ensure_ascii=False)) > MAX_BODY:
                        item["body"] = json.loads(json.dumps(payload, ensure_ascii=False)[:MAX_BODY])
                        item["bodyTruncated"] = True
                elif "pdf" in item["contentType"].lower():
                    item["isPdfResponse"] = True
            except Exception as exc:
                item["parseError"] = str(exc)[:300]
            captured.append(item)

        page.on("response", on_response)
        for url in PAGES:
            before = len(captured)
            try:
                response = page.goto(url, wait_until="domcontentloaded", timeout=90000)
                page.wait_for_timeout(9000)
                dom = page.locator("body").inner_text(timeout=15000)
                links = page.locator("a[href]").evaluate_all(
                    "(els) => els.map(a => ({text:(a.innerText||a.getAttribute('aria-label')||'').trim(), href:a.href})).filter(x => /pdf|download|attachment|financial|statement|قوائم|تحميل|مرفق/i.test(x.text+' '+x.href)).slice(0,150)"
                )
                reports.append({
                    "url": url,
                    "pageStatus": response.status if response else None,
                    "title": page.title(),
                    "bodyTextExcerpt": dom[:12000],
                    "candidateLinks": links,
                    "apiResponses": captured[before:],
                })
            except Exception as exc:
                reports.append({"url": url, "error": str(exc)[:500], "apiResponses": captured[before:]})
        browser.close()
    print(json.dumps({
        "schemaVersion": 1,
        "collectedAt": datetime.now(timezone.utc).isoformat(),
        "officialOriginOnly": True,
        "diagnosticOnly": True,
        "automaticApprovalEnabled": False,
        "pages": reports,
        "notes": [
            "This report records the actual requests issued by the official EGX financials page.",
            "It does not independently approve any company or calculate Sharia ratios.",
            "Truncated API payloads must not be used as collector inputs.",
        ],
    }, ensure_ascii=False, indent=2))

if __name__ == "__main__":
    main()
