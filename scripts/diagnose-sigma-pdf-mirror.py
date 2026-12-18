#!/usr/bin/env python3
"""Inspect Sigma Capital's mirror page for the EGX filing's attached PDFs."""
from __future__ import annotations
import json
from datetime import datetime, timezone
from playwright.sync_api import sync_playwright

URL = "https://www.sigma-cap.com/main/news_page_exact?newsId=46201100&newsType=EGX"

def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(locale="en-US")
        response = page.goto(URL, wait_until="domcontentloaded", timeout=90000)
        page.wait_for_timeout(5000)
        title = page.title()
        text = page.locator("body").inner_text(timeout=15000)
        links = page.locator("a[href]").evaluate_all(
            "(els) => els.map(a => ({text:(a.innerText||a.getAttribute('aria-label')||'').trim(),href:a.href})).filter(x => /pdf|download|attachment|financial|القوائم|بيان/i.test(x.text+' '+x.href)).slice(0,100)"
        )
        images = page.locator("img[src]").evaluate_all(
            "(els) => els.map(x => ({alt:x.alt||'',src:x.src})).filter(x => /pdf|file|document/i.test(x.alt+' '+x.src)).slice(0,50)"
        )
        browser.close()
    print(json.dumps({
        "collectedAt": datetime.now(timezone.utc).isoformat(),
        "source": URL,
        "pageStatus": response.status if response else None,
        "title": title,
        "textExcerpt": text[:8000],
        "candidateLinks": links,
        "candidateImages": images,
        "thirdPartyMirror": True,
        "note": "Any attachment found here is a retrieval mirror only; it must be matched to the EGX filing code, ISIN, date, period, currency and statement type before financial extraction.",
    }, ensure_ascii=False, indent=2))

if __name__ == "__main__":
    main()
