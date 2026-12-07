#!/usr/bin/env python3
"""Refresh the quarterly Boubyan Capital Egyptian Sharia list from its published PDF.

Fail closed: never replace the last good snapshot unless all numbered rows are
parsed, unique, and within a plausible list size.
"""
from __future__ import annotations
import hashlib, json, re, urllib.request
from html.parser import HTMLParser
from urllib.parse import urljoin, urlparse
from datetime import datetime, timezone
from pathlib import Path
import fitz

SOURCE_PAGE = "https://boubyancapital.com/brokerage/"
SOURCE_URL = "https://boubyancapital.com/media/filer_public/76/dd/76dda210-42c6-47a6-8ca5-73ea2507af50/egypt-list-q3-2026.pdf"  # Last verified fallback.
OUTPUT = Path("public/data/boubyan-sharia-universe.json")
TRIANGLE_TICKERS = {"ADIB", "AITG", "AMIA", "ASHC", "BTFH", "FAIT", "FAITA", "GIHD"}
NEW_ENTRANTS = {"ABUK", "ADCI"}
TICKER_TOKEN_RE = re.compile(r"\\b[A-Z]{4,5}\\b")
TRIANGLE_TICKERS = {"ADIB", "AITG", "AMIA", "ASHC", "BTFH", "FAIT", "FAITA", "GIHD"}
NEW_ENTRANTS = {"ABUK", "ADCI"}

class BoubyanLinkParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []
        self.href = None
        self.text = []
    def handle_starttag(self, tag, attrs):
        if tag.lower() == "a":
            self.href = dict(attrs).get("href")
            self.text = []
    def handle_data(self, data):
        if self.href is not None:
            self.text.append(data)
    def handle_endtag(self, tag):
        if tag.lower() == "a" and self.href is not None:
            self.links.append((self.href, " ".join(" ".join(self.text).split())))
            self.href, self.text = None, []

def discover_source_pdf():
    request = urllib.request.Request(SOURCE_PAGE, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(request, timeout=45) as response:
        if response.status != 200:
            raise RuntimeError(f"Boubyan brokerage page returned HTTP {response.status}")
        html = response.read().decode("utf-8", errors="replace")
    parser = BoubyanLinkParser()
    parser.feed(html)
    candidates = []
    for href, label in parser.links:
        url = urljoin(SOURCE_PAGE, href or "")
        parsed = urlparse(url)
        label_l = label.casefold()
        if parsed.scheme == "https" and parsed.hostname in {"boubyancapital.com", "www.boubyancapital.com"} and parsed.path.lower().endswith(".pdf") and ("egypt" in label_l or "مصر" in label):
            candidates.append(url)
    if not candidates:
        raise RuntimeError("Could not find the Egypt Sharia-compliant stocks PDF link on Boubyan's official brokerage page")
    return candidates[0]

def parse_boubyan_pdf(pdf_bytes: bytes, collected_at: str | None = None, source_url: str = SOURCE_URL, known_tickers: list[str] | None = None):
    document = fitz.open(stream=pdf_bytes, filetype="pdf")
    page_texts = [page.get_text("text", sort=True) for page in document]
    text = re.sub(r"\\s+", " ", " ".join(page_texts))
    if known_tickers is None:
        if not OUTPUT.exists():
            raise ValueError("A previously reviewed ticker snapshot is required to validate PDF extraction")
        previous = json.loads(OUTPUT.read_text(encoding="utf-8"))
        known_tickers = [str(row.get("ticker", "")).upper() for row in previous.get("entries", [])]
    known = set(known_tickers)
    if len(known_tickers) < 80 or len(known) != len(known_tickers):
        raise ValueError("Known Boubyan ticker reference is missing, too small, or contains duplicates")
    found = []
    seen = set()
    for token in TICKER_TOKEN_RE.findall(text):
        if token in known and token not in seen:
            found.append(token)
            seen.add(token)
    if found != known_tickers:
        missing = [ticker for ticker in known_tickers if ticker not in seen]
        raise ValueError(f"PDF ticker sequence differs from the reviewed reference; found={len(found)}, expected={len(known_tickers)}, missing={missing[:20]}. Manual source review is required before changing the universe.")
    issue = re.search(r"Issue Date\\s*:?\\s*(\\d{2}/\\d{2}/\\d{4})", text, re.I)
    issue_date = datetime.strptime(issue.group(1), "%d/%m/%Y").date().isoformat() if issue else None
    quarter = re.search(r"as of\\s+(Q[1-4]\\s+\\d{4})", text, re.I)
    if not issue_date or not quarter:
        raise ValueError("Source PDF does not contain a recognizable issue date and quarter")
    if "Approved by" not in text or "Sharia Advisory Board" not in text:
        raise ValueError("Source PDF is missing the Sharia Advisory Board approval statement")
    previous_entries = []
    if OUTPUT.exists():
        previous_entries = json.loads(OUTPUT.read_text(encoding="utf-8")).get("entries", [])
    by_ticker = {str(row.get("ticker", "")).upper(): row for row in previous_entries}
    entries = []
    for number, ticker in enumerate(found, start=1):
        old = dict(by_ticker.get(ticker, {}))
        old.update({
            "number": number,
            "ticker": ticker,
            "operatesAccordingToShariahProvisions": ticker in TRIANGLE_TICKERS,
            "newEntrant": ticker in NEW_ENTRANTS,
        })
        entries.append(old)
    return {
        "schemaVersion": 1,
        "source": "Boubyan Capital — List of Sharia Compliant Companies available for trading on the Egyptian Exchange",
        "sourceUrl": source_url,
        "sourceName": "Boubyan Capital Sharia Advisory Board",
        "issueDate": issue_date,
        "period": quarter.group(1).upper(),
        "collectedAt": collected_at or datetime.now(timezone.utc).isoformat(),
        "pdfSha256": hashlib.sha256(pdf_bytes).hexdigest(),
        "totalCompanies": len(entries),
        "entries": entries,
        "legend": {
            "triangle": "Company operates in accordance with the provisions of Islamic law, as marked in the source PDF.",
            "green": "New entrant in the source quarter. Color is not a separate Sharia ruling."
        },
        "matchingPolicy": "Match against EGX listed universe by ticker, then ISIN where available. Unmatched records require reconciliation.",
        "automaticFatwaEnabled": False,
        "automaticShariahApprovalEnabled": False,
    }

def reconcile(snapshot, egx_universe):
    by_ticker = {str(row.get("ticker", "")).upper(): row for row in egx_universe.get("stocks", [])}
    result = []
    for entry in snapshot["entries"]:
        match = by_ticker.get(entry["ticker"])
        item = dict(entry)
        item["egxListingStatus"] = "matched_current_egx_listing" if match else "not_matched_to_current_egx_universe"
        item["egxIsin"] = match.get("isin") if match else None
        item["egxCompanyName"] = match.get("companyName") if match else None
        item["isEGX33Member"] = bool(match and match.get("isEGX33Member"))
        result.append(item)
    snapshot = dict(snapshot)
    snapshot["entries"] = result
    snapshot["matchedCurrentEgxCount"] = sum(x["egxListingStatus"] == "matched_current_egx_listing" for x in result)
    snapshot["unmatchedEgxCount"] = len(result) - snapshot["matchedCurrentEgxCount"]
    snapshot["egx33MatchedCount"] = sum(x["isEGX33Member"] for x in result)
    snapshot["egxUniverseCollectedAt"] = egx_universe.get("collectedAt")
    snapshot["reconciliationNote"] = "An unmatched ticker is flagged for manual reconciliation; it is not automatically labelled non-compliant or delisted."
    return snapshot

def main():
    source_url = discover_source_pdf()
    request = urllib.request.Request(source_url, headers={"User-Agent": "Mozilla/5.0 (compatible; ShariaScreenBot/1.0)"})
    with urllib.request.urlopen(request, timeout=45) as response:
        if response.status != 200 or "pdf" not in response.headers.get("Content-Type", "").lower():
            raise RuntimeError(f"Boubyan source did not return a PDF: HTTP {response.status}")
        pdf_bytes = response.read()
    snapshot = parse_boubyan_pdf(pdf_bytes, source_url=source_url)
    egx_path = Path("public/data/egx-listed-stocks.json")
    if not egx_path.exists():
        raise RuntimeError("Official EGX listed-equity snapshot is required for reconciliation")
    egx = json.loads(egx_path.read_text(encoding="utf-8"))
    snapshot = reconcile(snapshot, egx)
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Boubyan quarter: {snapshot['period']} / {snapshot['issueDate']}")
    print(f"Companies parsed: {snapshot['totalCompanies']}; matched EGX: {snapshot['matchedCurrentEgxCount']}; unmatched: {snapshot['unmatchedEgxCount']}; EGX33 overlap: {snapshot['egx33MatchedCount']}")

if __name__ == "__main__":
    main()
