#!/usr/bin/env python3
"""Collect official EGX financial-statement filings from the page's real API call."""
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
PREVIOUS = Path("sharia-data/previous-disclosures-inbox.json")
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
    out, seen = [], set()
    for link in parser.links:
        url = urljoin(BASE, link["href"] or "")
        parsed = urlparse(url)
        if parsed.scheme != "https" or parsed.hostname != "beta.egx.com.eg":
            continue
        if not parsed.path.lower().startswith("/downloads/bulletins/") or not parsed.path.lower().endswith(".pdf"):
            continue
        if url not in seen:
            seen.add(url)
            out.append({"url": url, "label": link["label"]})
    return out

def parse_date(value: str):
    for fmt in ("%d/%m/%Y", "%Y-%m-%d", "%d-%m-%Y"):
        try:
            return datetime.strptime((value or "").strip(), fmt).date().isoformat()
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
        "section": row.get("section"),
        "sectionArabic": row.get("sectionArabic"),
        "sourceApi": API,
        "sourceUrl": PAGE,
        "disclosureUrl": BASE + "/ar/news/" + str(row.get("code")) if row.get("code") else PAGE,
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
    captured = []
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(locale="ar-EG")
        from_date = (date.today() - timedelta(days=365)).isoformat()
        to_date = date.today().isoformat()
        def widen_official_query(route):
            try:
                original = route.request.post_data_json or {}
            except Exception:
                original = {}
            payload = dict(original)
            payload.update({"pageNumber": 1, "pageSize": 20, "dateFrom": from_date, "dateTo": to_date})
            headers = dict(route.request.headers)
            headers["content-type"] = "application/json"
            route.continue_(post_data=json.dumps(payload), headers=headers)
        page.route("**/api/bff/egx/financial-statements-filter", widen_official_query)
        def capture(response):
            if response.url.split("?")[0] != API or response.request.method != "POST":
                return
            try:
                body = response.json()
                request_payload = response.request.post_data_json
                captured.append({"status": response.status, "payload": body, "request": request_payload})
            except Exception:
                return
        page.on("response", capture)
        response = page.goto(PAGE, wait_until="domcontentloaded", timeout=90000)
        if not response or response.status != 200:
            raise RuntimeError("Official EGX financial statements page did not load")
        page.wait_for_timeout(7000)
        if not captured:
            raise RuntimeError("The official EGX page did not produce its financial-statements API response")
        first = captured[-1]
        if first["status"] != 200:
            raise RuntimeError(f"Official EGX financial-statements API returned HTTP {first['status']}")
        request_payload = first["request"]
        if not isinstance(request_payload, dict) or not all(k in request_payload for k in ("pageNumber", "pageSize", "dateFrom", "dateTo")):
            raise RuntimeError("EGX financial API request schema was not captured")
        payload = first["payload"]
        total_pages = payload.get("totalPages")
        if payload.get("success") is not True or not isinstance(total_pages, int) or not 1 <= total_pages <= MAX_PAGES:
            raise RuntimeError(f"Unexpected EGX financial API pagination metadata: {payload!r}")
        raw_rows = list(payload.get("data", []))
        for page_no in range(2, total_pages + 1):
            next_payload = dict(request_payload, pageNumber=page_no)
            result = page.evaluate("""async ({api, body}) => {
              const response = await fetch(api, {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                credentials: 'same-origin',
                body: JSON.stringify(body)
              });
              const text = await response.text();
              let json = null;
              try { json = JSON.parse(text); } catch {}
              return {status: response.status, json, text: text.slice(0, 1000)};
            }""", {"api": API, "body": next_payload})
            body = result.get("json")
            if result.get("status") != 200 or not isinstance(body, dict) or body.get("success") is not True or body.get("pageNumber") != page_no:
                raise RuntimeError(f"EGX pagination request {page_no} failed: {result!r}")
            raw_rows.extend(body.get("data", []))
        browser.close()
    expected = payload.get("totalCount")
    if not isinstance(expected, int) or len(raw_rows) != expected:
        raise RuntimeError(f"Incomplete EGX result: collected {len(raw_rows)} of {expected}")
    fresh = [normalize_record(row) for row in raw_rows]
    previous = []
    if PREVIOUS.exists():
        try:
            previous = json.loads(PREVIOUS.read_text(encoding="utf-8")).get("records", [])
        except Exception as exc:
            raise RuntimeError(f"Existing official inbox could not be read safely: {exc}")
    by_id = {str(row.get("id")): row for row in previous if row.get("id")}
    for row in fresh:
        if row["attachments"]:
            by_id[row["id"]] = row
    records = sorted(by_id.values(), key=lambda x: x.get("publishedAt") or "", reverse=True)
    output = {
        "schemaVersion": 2,
        "source": "Egyptian Exchange official financial statements filter API",
        "sourceApi": API,
        "sourcePage": PAGE,
        "collectedAt": datetime.now(timezone.utc).isoformat(),
        "requestDateRange": {"from": request_payload.get("dateFrom"), "to": request_payload.get("dateTo")},
        "collector": "scripts/collect-egx-disclosures.py",
        "methodology": "Captured the actual official EGX financial-statements API response; preserved official PDF attachment URLs and filing metadata. No financial values are approved by collection.",
        "discoveredThisRun": len(raw_rows),
        "discoveredCount": len(records),
        "financialDisclosureCount": len(records),
        "records": records,
        "filteredCandidates": [
            {"id": row["id"], "title": row["title"], "reason": "No official EGX PDF attachment link found in the API record."}
            for row in fresh if not row["attachments"]
        ],
        "safety": {
            "automaticApprovalEnabled": False,
            "reason": "Collection only. Financial statement extraction, interest-bearing classification, market-cap denominators, business-activity review and independent Sharia review remain separate.",
        },
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(output, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"EGX financial statements received this run: {len(raw_rows)}")
    print(f"Historical official filings retained: {len(records)}")
    print(f"Current EGX date filter: {request_payload.get('dateFrom')} to {request_payload.get('dateTo')}")

if __name__ == "__main__":
    main()
