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
        network = []
        api_responses = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("request", lambda req: network.append({"url": req.url, "method": req.method, "resourceType": req.resource_type, "postData": req.post_data}) if req.resource_type in ("xhr", "fetch") else None)
        def capture_response(resp):
            if "index-constituents" in resp.url:
                try:
                    body = resp.text()
                except Exception as exc:
                    body = f"<body unavailable: {exc}>"
                api_responses.append({"url": resp.url, "status": resp.status, "contentType": resp.headers.get("content-type"), "body": body[:30000]})
        page.on("response", capture_response)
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
        pagination = []
        exact_two = page.get_by_text("2", exact=True)
        for i in range(min(exact_two.count(), 10)):
            el = exact_two.nth(i)
            try:
                pagination.append({"text": el.inner_text(timeout=500), "tag": el.evaluate("(e) => e.tagName"), "html": el.evaluate("(e) => e.parentElement.outerHTML.slice(0,1000)")})
            except Exception:
                pass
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
        api_url = "https://beta.egx.com.eg/api/bff/egx/index-constituents?indexName=EGX_SHARIAH"
        api_probe = {}
        try:
            api_response = page.request.get(api_url, timeout=30000)
            api_text = api_response.text()
            try:
                api_body = json.loads(api_text)
            except Exception:
                api_body = api_text[:12000]
            api_probe = {"url": api_url, "status": api_response.status, "contentType": api_response.headers.get("content-type"), "body": api_body}
        except Exception as exc:
            api_probe = {"url": api_url, "error": str(exc)}
        output = {
            "source": URL,
            "collectedAt": datetime.now(timezone.utc).isoformat(),
            "httpStatus": response.status if response else None,
            "title": page.title(),
            "bodyText": (page.locator("body").inner_text() or "")[:12000],
            "tables": table_info,
            "buttons": button_info,
            "paginationCandidates": pagination,
            "networkRequests": network[:200],
            "officialApiProbe": api_probe,
            "capturedApiResponses": api_responses,
            "links": link_info,
            "pageErrors": errors[:30],
            "automaticApprovalEnabled": False,
            "note": "Diagnostic only. No local/manual or third-party constituent list is substituted.",
        }
        print(json.dumps(output, ensure_ascii=False, indent=2))
        browser.close()

if __name__ == "__main__":
    main()
