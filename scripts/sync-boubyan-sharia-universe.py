#!/usr/bin/env python3
"""Refresh Boubyan's quarterly Egypt Sharia list from its official brokerage page.

The last verified snapshot is preserved unless the PDF passes identity, sequence,
date, approval, and extraction-completeness checks. Real additions/removals are
accepted only when the extracted list remains sufficiently consistent.
"""
from __future__ import annotations

import hashlib
import json
import re
import urllib.request
from datetime import date, datetime, timezone
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlparse

import fitz

SOURCE_PAGE = "https://boubyancapital.com/brokerage/"
SOURCE_URL = "https://boubyancapital.com/media/filer_public/76/dd/76dda210-42c6-47a6-8ca5-73ea2507af50/egypt-list-q3-2026.pdf"
OUTPUT = Path("public/data/boubyan-sharia-universe.json")
TICKER_TOKEN_RE = re.compile(r"\b[A-Z]{4,5}\b")
ISSUE_DATE_RE = re.compile(r"Issue Date\s*:?\s*(\d{2}/\d{2}/\d{4})", re.I)
QUARTER_RE = re.compile(r"as of\s+(Q[1-4]\s+\d{4})", re.I)
NEW_ENTRANTS_RE = re.compile(r"New Entrants\b\s*([A-Z]{4,5}(?:\s*-\s*[A-Z]{4,5})*)?", re.I)
MARKER_RE = re.compile(r"[▶◀►◄>]")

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
        if (parsed.scheme == "https"
                and parsed.hostname in {"boubyancapital.com", "www.boubyancapital.com"}
                and parsed.path.lower().endswith(".pdf")
                and ("egypt" in label_l or "مصر" in label)):
            candidates.append(url)
    if not candidates:
        raise RuntimeError("Could not find Egypt Sharia stocks PDF on Boubyan's official brokerage page")
    # The official page currently exposes one Egypt list link. Refuse ambiguity
    # rather than selecting an arbitrary PDF if its page structure changes.
    if len(set(candidates)) != 1:
        raise RuntimeError(f"Found {len(set(candidates))} Egypt PDF links; manual source selection is required")
    return candidates[0]


def _read_previous_entries(previous_entries):
    if previous_entries is not None:
        return list(previous_entries)
    if OUTPUT.exists():
        return json.loads(OUTPUT.read_text(encoding="utf-8")).get("entries", [])
    return []


def parse_boubyan_pdf(
    pdf_bytes: bytes,
    collected_at: str | None = None,
    source_url: str = SOURCE_URL,
    known_tickers: list[str] | None = None,
    eligible_tickers: list[str] | None = None,
    previous_entries: list[dict] | None = None,
):
    document = fitz.open(stream=pdf_bytes, filetype="pdf")
    page_texts = [page.get_text("text", sort=True) for page in document]
    full_text = " ".join(page_texts)
    normalized_text = re.sub(r"\s+", " ", full_text)

    previous_entries = _read_previous_entries(previous_entries)
    if known_tickers is None:
        known_tickers = [str(row.get("ticker", "")).upper() for row in previous_entries]
    known_tickers = [str(t).strip().upper() for t in known_tickers if str(t).strip()]
    known = set(known_tickers)
    if len(known) < 80 or len(known) != len(known_tickers):
        raise ValueError("Previous reviewed Boubyan ticker snapshot is missing, too small, or duplicated")

    eligible = {str(t).strip().upper() for t in (eligible_tickers or []) if str(t).strip()}
    # Include the previous list so legitimate exits can still be recognized,
    # and current EGX tickers so new Boubyan entrants can be discovered.
    candidate_pool = known | eligible
    all_ticker_like_tokens = list(dict.fromkeys(TICKER_TOKEN_RE.findall(normalized_text)))
    unknown_ticker_like_tokens = sorted(set(all_ticker_like_tokens) - candidate_pool)
    if unknown_ticker_like_tokens:
        raise ValueError(
            "PDF contains unrecognized 4-5 letter uppercase tokens that may be new tickers: "
            f"{unknown_ticker_like_tokens[:20]}; manual review required before replacing the last good list"
        )
    found, seen = [], set()
    for token in all_ticker_like_tokens:
        if token in candidate_pool and token not in seen:
            found.append(token)
            seen.add(token)

    if len(found) < 80:
        raise ValueError(
            f"Only {len(found)} recognizable tickers were extracted; refusing to replace the last good list"
        )
    common = known.intersection(found)
    retained_ratio = len(common) / len(known)
    added = sorted(set(found) - known)
    removed = sorted(known - set(found))
    change_count = len(added) + len(removed)
    max_change = max(20, int(len(known) * 0.30))
    if retained_ratio < 0.70 or change_count > max_change:
        raise ValueError(
            "Boubyan ticker changes exceed the automatic safety threshold "
            f"(retained={retained_ratio:.1%}, added={len(added)}, removed={len(removed)}); manual review required"
        )

    issue = ISSUE_DATE_RE.search(normalized_text)
    quarter = QUARTER_RE.search(normalized_text)
    issue_date = datetime.strptime(issue.group(1), "%d/%m/%Y").date().isoformat() if issue else None
    if not issue_date or not quarter:
        raise ValueError("Source PDF does not contain a recognizable issue date and quarter")
    if "Approved by" not in normalized_text or "Sharia Advisory Board" not in normalized_text:
        raise ValueError("Source PDF is missing the Sharia Advisory Board approval statement")

    previous_issue_date = None
    if OUTPUT.exists():
        previous_snapshot = json.loads(OUTPUT.read_text(encoding="utf-8"))
        previous_issue_date = previous_snapshot.get("issueDate")
    if previous_issue_date:
        old_date = date.fromisoformat(previous_issue_date)
        new_date = date.fromisoformat(issue_date)
        if new_date < old_date:
            raise ValueError(f"Refusing older Boubyan issue date {issue_date}; current snapshot is {previous_issue_date}")
        if new_date == old_date and change_count:
            raise ValueError("Ticker membership changed without a newer issue date; manual source review required")

    old_by_ticker = {str(row.get("ticker", "")).upper(): row for row in previous_entries}
    new_entrant_match = NEW_ENTRANTS_RE.search(normalized_text)
    previous_new_entrant_count = sum(bool(row.get("newEntrant")) for row in previous_entries)
    if previous_new_entrant_count and not new_entrant_match:
        raise ValueError("Could not verify the New Entrants legend in the new PDF; preserving the last good snapshot")
    new_entrants = (
        set(re.findall(r"[A-Z]{4,5}", new_entrant_match.group(1) or ""))
        if new_entrant_match else set()
    )
    if not new_entrants.issubset(set(found)):
        raise ValueError("The New Entrants legend contains a ticker not found in the company table")

    marked_tickers = set()
    for page_text in page_texts:
        for line in page_text.splitlines():
            tokens = [token for token in TICKER_TOKEN_RE.findall(line) if token in candidate_pool]
            if not tokens:
                continue
            for ticker in tokens:
                prefix = line.split(ticker, 1)[0]
                if MARKER_RE.search(prefix):
                    marked_tickers.add(ticker)

    previous_marked_count = sum(
        bool(row.get("operatesAccordingToShariahProvisions")) for row in previous_entries
    )
    marker_extraction_verified = bool(marked_tickers)
    if previous_marked_count and not marker_extraction_verified:
        raise ValueError("Could not verify Sharia triangle markers in the new PDF; preserving the last good snapshot")
    if previous_marked_count >= 3 and len(marked_tickers) < max(1, int(previous_marked_count * 0.75)):
        raise ValueError(
            "Too few Sharia triangle markers were extracted compared with the prior reviewed PDF; "
            "manual review required before replacing source flags"
        )

    entries = []
    for number, ticker in enumerate(found, start=1):
        old = dict(old_by_ticker.get(ticker, {}))
        marker_detected = ticker in marked_tickers
        old.update({
            "number": number,
            "ticker": ticker,
            "operatesAccordingToShariahProvisions": (
                marker_detected if marker_extraction_verified
                else bool(old.get("operatesAccordingToShariahProvisions", False))
            ),
            "triangleMarkerDetectedInCurrentPdf": marker_detected if marker_extraction_verified else None,
            "newEntrant": ticker in new_entrants,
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
        "changeDetection": {
            "baselineAvailable": True,
            "addedTickers": added,
            "removedTickers": removed,
            "changesDetected": bool(added or removed),
            "previousTickerCount": len(known),
        },
        "legendExtraction": {
            "triangleMarkersVerified": marker_extraction_verified,
            "newEntrantsLegendVerified": bool(new_entrant_match),
            "triangleMarkerCount": len(marked_tickers),
            "newEntrantCount": len(new_entrants),
        },
        "legend": {
            "triangle": "Company operates in accordance with the provisions of Islamic law, as marked in the source PDF.",
            "green": "New entrant in the source quarter. Color is not a separate Sharia ruling."
        },
        "matchingPolicy": "Match against the full EGX listed-equity universe by ticker, then ISIN where available. Unmatched records require reconciliation.",
        "automaticFatwaEnabled": False,
        "automaticShariahApprovalEnabled": False,
    }


def reconcile(snapshot, egx_universe):
    by_ticker = {str(row.get("ticker", "")).upper(): row for row in egx_universe.get("stocks", [])}
    result = []
    for entry in snapshot["entries"]:
        match = by_ticker.get(entry["ticker"])
        item = dict(entry)
        item["egxListingStatus"] = "matched_current_egx_stock_info_feed" if match else "not_matched_in_current_egx_stock_info_feed"
        item["egxFeedMatchStatus"] = "matched_current_egx_stock_info_feed" if match else "not_found_in_current_egx_stock_info_feed"
        item["egxIsin"] = match.get("isin") if match else None
        item["egxCompanyName"] = match.get("companyName") if match else None
        item["isEGX33Member"] = bool(match and match.get("isEGX33Member"))
        # The PDF title states that this is the list of companies available for
        # trading on EGX. A miss in the current EGX stock-info feed is not proof
        # of delisting; preserve that source statement separately.
        item["boubyanEgxAvailability"] = f"available_for_trading_per_boubyan_{snapshot.get('period', '').lower().replace(' ', '_')}"
        result.append(item)
    snapshot = dict(snapshot)
    snapshot["entries"] = result
    snapshot["matchedCurrentEgxCount"] = sum(x["egxListingStatus"] == "matched_current_egx_stock_info_feed" for x in result)
    snapshot["unmatchedEgxCount"] = len(result) - snapshot["matchedCurrentEgxCount"]
    snapshot["unmatchedCurrentEgxStockInfoFeedCount"] = snapshot["unmatchedEgxCount"]
    snapshot["egx33MatchedCount"] = sum(x["isEGX33Member"] for x in result)
    snapshot["egxUniverseCollectedAt"] = egx_universe.get("collectedAt")
    snapshot["reconciliationNote"] = "An unmatched ticker means only that no identity match was found in the current EGX stock-info feed. Boubyan titles this dated list as companies available for trading on EGX; a feed miss is not evidence of delisting or non-compliance. Preserve the source company names and reconcile ISINs separately."
    return snapshot


def main():
    source_url = discover_source_pdf()
    request = urllib.request.Request(source_url, headers={"User-Agent": "Mozilla/5.0 (compatible; ShariaScreenBot/1.0)"})
    with urllib.request.urlopen(request, timeout=45) as response:
        content_type = response.headers.get("Content-Type", "").lower()
        if response.status != 200 or "pdf" not in content_type:
            raise RuntimeError(f"Boubyan source did not return a PDF: HTTP {response.status}, content-type={content_type}")
        pdf_bytes = response.read()

    egx_path = Path("public/data/egx-listed-stocks.json")
    if not egx_path.exists():
        raise RuntimeError("Official EGX listed-equity snapshot is required for reconciliation")
    egx = json.loads(egx_path.read_text(encoding="utf-8"))
    eligible_tickers = [row.get("ticker", "") for row in egx.get("stocks", [])]

    snapshot = parse_boubyan_pdf(
        pdf_bytes,
        source_url=source_url,
        eligible_tickers=eligible_tickers,
    )
    snapshot = reconcile(snapshot, egx)
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Boubyan quarter: {snapshot['period']} / {snapshot['issueDate']}")
    print(
        f"Companies parsed: {snapshot['totalCompanies']}; matched EGX: "
        f"{snapshot['matchedCurrentEgxCount']}; unmatched: {snapshot['unmatchedEgxCount']}; "
        f"EGX33 overlap: {snapshot['egx33MatchedCount']}; "
        f"added: {snapshot['changeDetection']['addedTickers']}; "
        f"removed: {snapshot['changeDetection']['removedTickers']}"
    )


if __name__ == "__main__":
    main()
