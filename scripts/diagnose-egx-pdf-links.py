#!/usr/bin/env python3
"""Diagnose official EGX financial PDF attachment URL availability."""
from __future__ import annotations
import json
from datetime import datetime, timezone
from playwright.sync_api import sync_playwright

BASE = "https://beta.egx.com.eg"
PAGE = BASE + "/ar/media-center?tab=financials"
API = BASE + "/api/bff/egx/financial-statements-filter"
FILE = "348439_1.pdf"
PATHS = [
    "/downloads/Bulletins/" + FILE,
    "/Downloads/Bulletins/" + FILE,
    "/downloads/bulletins/" + FILE,
    "/Downloads/bulletins/" + FILE,
]

def main():
    captured = []
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(locale="ar-EG")
        api_rows = []
        def on_response(response):
            if response.url.split("?")[0] == API:
                try:
                    api_rows.extend(response.json().get("data", []))
                except Exception:
                    pass
        page.on("response", on_response)
        page.goto(PAGE, wait_until="domcontentloaded", timeout=90000)
        page.wait_for_timeout(7000)
        row = next((x for x in api_rows if x.get("code") == 299126), None)
        links = []
        if row:
            import re
            links = re.findall(r'href=["\']([^"\']+\.pdf[^"\']*)', row.get("contentArabic", ""))
        candidates = []
        for path in PATHS[:1]:
            candidates.append(BASE + path)
            candidates.append("https://www.egx.com.eg" + path)
            candidates.append("http://www.egx.com.eg" + path)
            candidates.append("http://egx.com.eg" + path)
        for url in dict.fromkeys(candidates):
            tab = browser.new_page()
            try:
                response = tab.goto(url, wait_until="commit", timeout=20000)
                body = response.body() if response else b""
                captured.append({
                    "url": url,
                    "status": response.status if response else None,
                    "contentType": response.headers.get("content-type", "") if response else "",
                    "contentLength": len(body),
                    "pdfMagic": body.startswith(b"%PDF"),
                    "finalUrl": response.url if response else None,
                    "bodyExcerpt": "" if body.startswith(b"%PDF") else body[:500].decode("utf-8", "replace"),
                })
            except Exception as exc:
                captured.append({"url": url, "error": str(exc)[:400]})
            finally:
                tab.close()
        browser.close()
    print(json.dumps({
        "collectedAt": datetime.now(timezone.utc).isoformat(),
        "officialPage": PAGE,
        "filingCode": 299126,
        "apiLinks": links,
        "tests": captured,
    }, ensure_ascii=False, indent=2))

if __name__ == "__main__":
    main()
