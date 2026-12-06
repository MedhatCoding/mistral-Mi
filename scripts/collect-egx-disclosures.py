#!/usr/bin/env python3
"""Collect official EGX financial-statement filings and PDF attachment links."""
from __future__ import annotations
import hashlib
import json
import re
from datetime import date, datetime, timedelta, timezone
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlparse

BASE = "https://beta.egx.com.eg"
PAGE = BASE + "/ar/media-center?tab=financials"
API = BASE + "/api/bff/egx/financial-statements-filter"
OUT = Path("sharia-data/disclosures-inbox.json")
WINDOW_DAYS = 365
PAGE_SIZE = 100
MAX_PAGES = 100
ISIN_RE = re.compile(r"\b(EGS[A-Z0-9]{9})\b", re.I)
TICKER_RE = re.compile(r"\b([A-Z0-9]{2,8})\.CA\b", re.I)

class AnchorParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []
        self._href = None
        self._text = []

    def handle_starttag(self, tag, attrs):
        if tag.lower() == "a":
            self._href = dict(attrs).get("href")
            self._text = []

    def handle_data(self, data):
        if self._href is not None:
            self._text.append(data)

    def handle_endtag(self, tag):
        if tag.lower() == "a" and self._href is not None:
            self.links.append({"href": self._href, "label": " ".join(" ".join(self._text).split())})
            self._href = None
            self._text = []

def official_pdf_attachments(html: str):
    parser = AnchorParser()
    parser.feed(html or "")
    out = []
    seen = set()
    for link in parser.links:
        url = urljoin(BASE, link["href"] or "")
        parsed = urlparse(url)
        if parsed.scheme != "https" or parsed.hostname != "beta.egx.com.eg":
            continue
        if not parsed.path.lower().startswith("/downloads/bulletins/") or not parsed.path.lower().endswith(".pdf"):
            continue
        if url in seen:
            continue
        seen.add(url)
        out.append({"url": url, "label": link["label"]})
    return out

def parse_date(value: str):
    value = (value or "").strip()
    for fmt in ("%d/%m/%Y", "%Y-%m-%d", "%d-%m-%Y"):
        try:
            return datetime.strptime(value, fmt).date().isoformat()
        except ValueError:
            pass
    return None

def extract_period(text: str):
    match = re.search(
        r"(?:from|من)\s*(\d{1,2}[/-]\d{1,2}[/-]\d{4}|\d{4}-\d{2}-\d{2})\s*(?:to|الى|إلى)\s*(\d{1,2}[/-]\d{1,2}[/-]\d{4}|\d{4}-\d{2}-\d{2})",
        text or "", re.I
    )
    if not match:
        return {"start": None, "end": None}
    return {"start": parse_date(match.group(1)), "end": parse_date(match.group(2))}

def normalize_record(row):
    if not isinstance(row, dict):
        raise ValueError("filing row is not an object")
    heading = row.get("headingArabic") or row.get("heading") or ""
    content = row.get("contentArabic") or row.get("content") or ""
    combined = heading + "\n" + re.sub(r"<[^>]+>", " ", content)
    ticker_match = TICKER_RE.search(heading + " " + str(row.get("heading", "")))
    isin_match = ISIN_RE.search(combined)
    attachments = official_pdf_attachments(row.get("contentArabic") or row.get("content") or "")
    scope = "standalone" if re.search(r"standalone|مستقلة|غير المجمعة", combined, re.I) else (
        "consolidated" if re.search(r"consolidated|مجمعة", combined, re.I) else "unspecified"
    )
    currency_text = re.search(r"(?:Currency|العملة)\s*:?\s*([^<\n]+)", combined, re.I)
    currency_raw = currency_text.group(1).strip() if currency_text else None
    currency = None
    if currency_raw:
        if "$" in currency_raw or re.search(r"USD|دولار", currency_raw, re.I):
            currency = "USD"
        elif "€" in currency_raw or re.search(r"EUR|يورو", currency_raw, re.I):
            currency = "EUR"
        elif "£" in currency_raw or re.search(r"EGP|جنيه", currency_raw, re.I):
            currency = "EGP"
    audit_match = re.search(r"(?:Audit Status|حالة المراجعة|تقرير الفحص)\s*:?\s*([^<\n]+)", combined, re.I)
    return {
        "id": str(row.get("code", "")),
        "publishedAt": row.get("dateStamp"),
        "title": heading.strip(),
        "companyName": re.sub(r"\s*\([^)]*\.CA\).*", "", heading).strip(),
        "companySymbols": [ticker_match.group(1).upper()] if ticker_match else [],
        "isin": isin_match.group(1).upper() if isin_match else None,
        "currency": currency,
        "currencySourceText": currency_raw,
        "period": extract_period(combined),
        "statementScope": scope,
        "auditStatus": audit_match.group(1).strip() if audit_match else None,
        "sectionId": row.get("secId"),
        "sourceApi": API,
        "sourceUrl": PAGE,
        "sourceRecordSha256": hashlib.sha256(json.dumps(row, ensure_ascii=False, sort_keys=True).encode("utf-8")).hexdigest(),
        "attachments": attachments,
        "rawSummary": re.sub(r"<[^>]+>", " ", content)[:3000],
        "reviewRequired": True,
        "screeningStatus": "not_screened",
    }

def normalize_payload(payload):
    if not isinstance(payload, dict) or payload.get("success") is not True:
        raise ValueError("official EGX financial-statements-filter did not return success=true")
    rows = payload.get("data")
    if not isinstance(rows, list):
        raise ValueError("official EGX response data is not a list")
    total = payload.get("totalCount")
    if not isinstance(total, int) or total < len(rows):
        raise ValueError("official EGX response has invalid totalCount")
    return [normalize_record(row) for row in rows]

def main():
    from playwright.sync_api import sync_playwright
    end_date = date.today()
    start_date = end_date - timedelta(days=WINDOW_DAYS)
    payload = {"interval": 50, "pageNumber": 1, "pageSize": PAGE_SIZE,
               "dateFrom": start_date.isoformat(), "dateTo": end_date.isoformat()}
    collected = []
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(locale="ar-EG")
        response = page.goto(PAGE, wait_until="domcontentloaded", timeout=90000)
        if not response or response.status != 200:
            raise RuntimeError("Official EGX financial statements page did not load")
        page.wait_for_timeout(2500)
        page_response = page.request.post(
            API, data=payload,
            headers={"Origin": BASE, "Referer": PAGE},
            timeout=60000,
        )
        if page_response.status != 200:
            raise RuntimeError(f"Official EGX financial statements API returned HTTP {page_response.status}")
        first = page_response.json()
        if first.get("success") is not True:
            raise RuntimeError(f"Official EGX financial statements API error: {first.get('message')}")
        total_pages = first.get("totalPages")
        if not isinstance(total_pages, int) or total_pages < 1 or total_pages > MAX_PAGES:
            raise RuntimeError(f"Unexpected EGX totalPages: {total_pages!r}")
        if first.get("pageNumber") not in (1, None):
            raise RuntimeError("EGX first page response pageNumber mismatch")
        collected.extend(normalize_payload(first))
        for page_no in range(2, total_pages + 1):
            next_payload = dict(payload, pageNumber=page_no)
            result = page.request.post(API, data=next_payload,
                headers={"Origin": BASE, "Referer": PAGE}, timeout=60000)
            if result.status != 200:
                raise RuntimeError(f"EGX page {page_no} returned HTTP {result.status}")
            body = result.json()
            if body.get("success") is not True or body.get("pageNumber") != page_no:
                raise RuntimeError(f"EGX page {page_no} response failed validation")
            collected.extend(normalize_payload(body))
        browser.close()
    ids = [x["id"] for x in collected]
    if len(ids) != len(set(ids)):
        raise RuntimeError("Duplicate official filing IDs found across EGX pages")
    api_total = first["totalCount"]
    if len(collected) != api_total:
        raise RuntimeError(f"Incomplete EGX archive: collected {len(collected)} of {api_total}")
    records = [x for x in collected if x["attachments"]]
    output = {
        "schemaVersion": 2,
        "source": "Egyptian Exchange official financial statements filter API",
        "sourceApi": API,
        "sourcePage": PAGE,
        "collectedAt": datetime.now(timezone.utc).isoformat(),
        "dateRange": {"from": start_date.isoformat(), "to": end_date.isoformat()},
        "collector": "scripts/collect-egx-disclosures.py",
        "methodology": "Official EGX financial statements API; PDF attachment links are retained with metadata and not treated as approved financial values.",
        "discoveredCount": len(collected),
        "financialDisclosureCount": len(records),
        "records": records,
        "filteredCandidates": [
            {"id": x["id"], "title": x["title"], "reason": "No official EGX PDF attachment link found in the API record."}
            for x in collected if not x["attachments"]
        ],
        "safety": {
            "automaticApprovalEnabled": False,
            "reason": "Collection only. Financial statement extraction, classification of interest-bearing items, market-cap denominators, activity review and independent Sharia review remain separate.",
        },
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(output, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"EGX official financial statement records: {len(collected)}")
    print(f"Records with official PDF attachments: {len(records)}")
    print(f"Date range: {start_date.isoformat()} to {end_date.isoformat()}")

if __name__ == "__main__":
    main()
