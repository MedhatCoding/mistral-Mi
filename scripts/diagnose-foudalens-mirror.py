#!/usr/bin/env python3
"""Inspect FoudaLens's permanent mirror of EGX PDFs for a known listed issuer."""
from __future__ import annotations
import json
from datetime import datetime, timezone
from playwright.sync_api import sync_playwright

URL = "https://foudalens.com/en/disclosures/CFGH.CA"

def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(locale="en-US")
        response = page.goto(URL, wait_until="domcontentloaded", timeout=90000)
        page.wait_for_timeout(4000)
        text = page.locator("body").inner_text(timeout=15000)
        links = page.locator("a[href]").evaluate_all(
            "(els) => els.map(a => ({text:(a.innerText||a.getAttribute('aria-label')||'').trim(),href:a.href})).filter(x => /pdf|download|disclosure|financial|القوائم/i.test(x.text+' '+x.href)).slice(0,200)"
        )
        browser.close()
    print(json.dumps({
        "collectedAt": datetime.now(timezone.utc).isoformat(),
        "source": URL,
        "pageStatus": response.status if response else None,
        "textExcerpt": text[:10000],
        "candidateLinks": links,
        "thirdPartyMirror": True,
        "validationRequired": ["ticker", "ISIN", "EGX disclosure ID", "publication date", "financial period", "standalone/consolidated type", "currency"],
    }, ensure_ascii=False, indent=2))

if __name__ == "__main__":
    main()
