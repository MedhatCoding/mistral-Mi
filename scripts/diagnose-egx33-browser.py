#!/usr/bin/env python3
"""Browser-level diagnostic for the official EGX33 constituents page."""
from __future__ import annotations
import json
from datetime import datetime, timezone
from pathlib import Path
from playwright.sync_api import sync_playwright

URL = "https://beta.egx.com.eg/ar/market/indices/constituents?index=EGX_SHARIAH"

def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(locale="ar-EG", accept_downloads=True)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        response = page.goto(URL, wait_until="networkidle", timeout=90000)
        page.wait_for_timeout(12000)
        tables = page.locator("table")
        table_info = []
        for i in range(min(tables.count(), 5)):
            table = tables.nth(i)
            table_info.append({
                "index": i,
                "headers": table.locator("thead th").all_text_contents(),
                "rows": table.locator("tbody tr").all_text_contents()[:60],
            })
        buttons = page.locator("button")
        button_info = []
        for i in range(min(buttons.count(), 100)):
            b = buttons.nth(i)
            label = (b.inner_text(timeout=1000) or "").strip()
            if label:
                button_info.append(label[:100])
        links = page.locator("a")
        link_info = []
        for i in range(min(links.count(), 150)):
            a = links.nth(i)
            label = (a.inner_text(timeout=1000) or "").strip()
            href = a.get_attribute("href")
            if label or href:
                link_info.append({"text": label[:100], "href": href})
        output = {
            "source": URL,
            "collectedAt": datetime.now(timezone.utc).isoformat(),
            "httpStatus": response.status if response else None,
            "title": page.title(),
            "bodyText": (page.locator("body").inner_text() or "")[:12000],
            "tables": table_info,
            "buttons": button_info,
            "links": link_info,
            "pageErrors": errors[:30],
            "automaticApprovalEnabled": False,
            "note": "Diagnostic only. No local/manual or third-party constituent list is substituted.",
        }
        print(json.dumps(output, ensure_ascii=False, indent=2))
        browser.close()

if __name__ == "__main__":
    main()
