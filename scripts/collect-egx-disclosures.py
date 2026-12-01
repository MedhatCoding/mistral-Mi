#!/usr/bin/env python3
"""Collect official EGX financial-statement disclosures into a review inbox.

This deliberately does NOT infer Sharia approval or extract accounting values
from unverified PDF layouts. It discovers official disclosure pages and source
attachments so a later, auditable parser can process each statement.
"""
from __future__ import annotations

import json
import re
import sys
import time
from datetime import datetime, timezone
from html.parser import HTMLParser
from urllib.parse import urljoin, urlparse
from urllib.request import Request, urlopen

BASE = "https://beta.egx.com.eg"
LISTING_PAGES = [
    BASE + "/ar",
    BASE + "/ar/media-center?tab=financials",
    BASE + "/ar/media-center?tab=disclosures",
    BASE + "/en/media-center?tab=financials",
]
OUT = "disclosures-inbox.json"
MAX_NEWS = 60
FINANCIAL_TERMS = (
    "قوائم مالية", "القوائم المالية", "نتائج الأعمال", "نتائج اعمال",
    "ميزانية", "مركز مالي", "تقرير مراقب الحسابات", "financial statement",
    "financial statements", "financial results", "auditor report",
    "quarter", "annual results", "interim financial",
)
TICKER_RE = re.compile(r"\b([A-Z0-9]{2,12})\.CA\b", re.I)
ISIN_RE = re.compile(r"\bEGS[A-Z0-9]{9,12}\b", re.I)
NEWS_RE = re.compile(r"/(?:ar|en)/news/(\d+)", re.I)


def get(url: str) -> str:
    headers = {
        "User-Agent": "Mozilla/5.0 (compatible; MeAI-EGX-DisclosureCollector/1.0)",
        "Accept": "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
        "Accept-Language": "ar,en;q=0.8",
    }
    last_error = None
    for attempt in range(3):
        try:
            req = Request(url, headers=headers)
            with urlopen(req, timeout=30) as response:
                if response.status != 200:
                    raise RuntimeError(f"HTTP {response.status}: {url}")
                return response.read().decode("utf-8", "replace")
        except Exception as exc:
            last_error = exc
            if attempt < 2:
                time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"{url}: {last_error}")


class PageParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links: list[tuple[str, str]] = []
        self.text: list[str] = []
        self._href: str | None = None
        self._anchor: list[str] = []
        self._skip = 0

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag in ("script", "style", "noscript"):
            self._skip += 1
        if tag == "a" and attrs.get("href"):
            self._href = attrs["href"]
            self._anchor = []

    def handle_endtag(self, tag):
        if tag in ("script", "style", "noscript") and self._skip:
            self._skip -= 1
        if tag == "a" and self._href:
            label = " ".join(" ".join(self._anchor).split())
            self.links.append((self._href, label))
            self._href = None
            self._anchor = []

    def handle_data(self, data):
        if self._skip:
            return
        value = " ".join(data.split())
        if value:
            self.text.append(value)
            if self._href is not None:
                self._anchor.append(value)


def parse_page(url: str) -> tuple[list[tuple[str, str]], str]:
    parser = PageParser()
    raw = get(url)
    parser.feed(raw)
    links = list(parser.links)
    # The beta EGX site hydrates news cards from embedded JSON. Those URLs
    # are not always represented by ordinary <a href> elements.
    for match in NEWS_RE.finditer(raw):
        links.append((match.group(0), ""))
    return links, " ".join(parser.text)


def is_financial(text: str) -> bool:
    low = text.casefold()
    return any(term.casefold() in low for term in FINANCIAL_TERMS)


def main():
    discovered: dict[str, dict] = {}
    listing_errors = []
    for page in LISTING_PAGES:
        try:
            links, _ = parse_page(page)
            for href, label in links:
                match = NEWS_RE.search(href)
                if match:
                    news_id = match.group(1)
                    discovered.setdefault(news_id, {"id": news_id, "url": urljoin(BASE, href), "listing_label": label})
        except Exception as exc:
            listing_errors.append({"url": page, "error": str(exc)})

    # EGX pages may render their list client-side. Never invent IDs or use search-engine snippets.
    records = []
    for item in list(discovered.values())[:MAX_NEWS]:
        try:
            links, body = parse_page(item["url"])
            # The first meaningful anchor/title text is retained as a fallback; full body is source evidence.
            if not is_financial(body + " " + item.get("listing_label", "")):
                continue
            pdfs = []
            for href, label in links:
                absolute = urljoin(item["url"], href)
                parsed = urlparse(absolute)
                if parsed.netloc.endswith("egx.com.eg") and (".pdf" in parsed.path.lower() or "download" in parsed.path.lower() or "attachment" in parsed.path.lower()):
                    pdfs.append({"url": absolute, "label": label[:240]})
            ticker = sorted(set(x.upper() for x in TICKER_RE.findall(body)))
            isins = sorted(set(x.upper() for x in ISIN_RE.findall(body)))
            records.append({
                "id": item["id"],
                "url": item["url"],
                "title": item.get("listing_label") or body[:260],
                "companySymbols": ticker,
                "isins": isins,
                "publishedText": None,
                "attachments": pdfs,
                "source": "EGX official website",
                "discoveredAt": datetime.now(timezone.utc).isoformat(),
                "extractionStatus": "awaiting_structured_financial_extraction",
                "screeningStatus": "insufficient_data",
                "accountingValues": None,
                "approval": None,
            })
            time.sleep(0.15)
        except Exception as exc:
            print(f"warning: failed to parse {item['url']}: {exc}", file=sys.stderr)

    result = {
        "schemaVersion": 1,
        "source": "Egyptian Exchange (EGX) official website",
        "sourcePages": LISTING_PAGES,
        "collectedAt": datetime.now(timezone.utc).isoformat(),
        "collector": "scripts/collect-egx-disclosures.py",
        "methodology": "AAOIFI Sharia Standard No. 21 is the intended screening reference; this collector only discovers disclosures and does not issue rulings.",
        "automationState": "discovery_only" if records else "source_unavailable_or_client_rendered",
        "listingPageErrors": listing_errors,
        "discoveredCount": len(discovered),
        "financialDisclosureCount": len(records),
        "records": records,
        "safety": {
            "automaticApprovalEnabled": False,
            "reason": "Financial statement line items and business activities require verified extraction; no ticker is approved from disclosure discovery alone.",
        },
    }
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=2)
    print(f"EGX disclosures discovered: {len(discovered)}; financial disclosures: {len(records)}")
    if not discovered:
        print("EGX listing page did not expose news links in server-rendered HTML; inbox is marked unavailable.")
    # A zero-result run is not a false success; keep the JSON for diagnostics but fail the job.
    if not discovered:
        raise SystemExit(2)


if __name__ == "__main__":
    main()
