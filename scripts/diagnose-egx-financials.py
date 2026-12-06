#!/usr/bin/env python3
"""Inspect the official EGX media-centre frontend for same-origin API routes.

This is a discovery-only diagnostic: it never writes disclosures into the
screening inbox and never treats third-party data as official.
"""
from __future__ import annotations

import json
import re
import sys
from datetime import datetime, timezone
from html.parser import HTMLParser
from urllib.parse import urljoin, urlparse
from urllib.request import Request, urlopen

BASE = "https://beta.egx.com.eg"
PAGE = BASE + "/ar/media-center?tab=financials"
INDEX_PAGE = BASE + "/ar/market/indices/constituents?index=EGX_SHARIAH"
MAX_ASSETS = 40
MAX_BYTES = 8 * 1024 * 1024
ROUTE_RE = re.compile(
    r"""(?ix)(?:["'\x60])([^"'\x60]{0,180}(?:api/|financial|disclosure|media-center|news|attachment|document|download)[^"'\x60]{0,180})(?:["'\x60])"""
)
URL_RE = re.compile(r"""https?://[^\s"'\x60<>]+""", re.I)


class ScriptParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.scripts = []

    def handle_starttag(self, tag, attrs):
        if tag.lower() == "script":
            src = dict(attrs).get("src")
            if src:
                self.scripts.append(src)


def allowed_same_origin(url: str) -> bool:
    p = urlparse(url)
    return p.scheme == "https" and p.hostname == "beta.egx.com.eg"


def extract_candidates(text: str) -> list[str]:
    found = set()
    for match in ROUTE_RE.findall(text):
        value = match.strip()
        if value and len(value) <= 300:
            found.add(value)
    for value in URL_RE.findall(text):
        if allowed_same_origin(value):
            found.add(value.rstrip("),;"))
    return sorted(found)[:500]


def fetch(url: str) -> tuple[int, str, str]:
    if not allowed_same_origin(url):
        raise ValueError("Refusing non-official or non-HTTPS URL")
    request = Request(url, headers={"User-Agent": "EGX-Financial-Disclosure-Diagnostic/1.0"})
    with urlopen(request, timeout=25) as response:
        final_url = response.geturl()
        if not allowed_same_origin(final_url):
            raise ValueError("Redirect left the official EGX origin")
        raw = response.read(MAX_BYTES + 1)
        if len(raw) > MAX_BYTES:
            raise ValueError("Response exceeded diagnostic size limit")
        return response.status, response.headers.get("Content-Type", ""), raw.decode("utf-8", "replace")


def main():
    pages = []
    scripts = []
    candidates = set()
    for page_url in (PAGE, INDEX_PAGE):
        status, content_type, html = fetch(page_url)
        parser = ScriptParser()
        parser.feed(html)
        candidates.update(extract_candidates(html))
        pages.append({"url": page_url, "status": status, "contentType": content_type, "bytes": len(html.encode("utf-8")), "scriptCountFound": len(parser.scripts)})
        for raw_src in parser.scripts[:MAX_ASSETS]:
            asset = urljoin(page_url, raw_src)
            if not allowed_same_origin(asset):
                continue
            try:
                asset_status, asset_type, js = fetch(asset)
                matches = extract_candidates(js)
                candidates.update(matches)
                scripts.append({
                    "url": asset, "status": asset_status, "contentType": asset_type,
                    "bytes": len(js.encode("utf-8")), "candidateCount": len(matches),
                    "candidates": matches[:100],
                })
            except Exception as exc:
                scripts.append({"url": asset, "error": str(exc)})
    output = {
        "sources": [PAGE, INDEX_PAGE],
        "officialOriginOnly": True,
        "diagnosticOnly": True,
        "automaticApprovalEnabled": False,
        "collectedAt": datetime.now(timezone.utc).isoformat(),
        "pages": pages,
        "scriptsInspected": scripts,
        "candidateRoutesAndUrls": sorted(candidates),
        "notes": [
            "Candidates are unverified strings found in official HTML/JavaScript, not confirmed API contracts.",
            "No filing was downloaded, parsed, or approved by this diagnostic.",
            "The EGX33 constituent page is inspected alongside the financial disclosures page to locate its official data endpoint.",
            "Only promote a route into the collector after validating its response schema and attached official documents.",
        ],
    }
    print(json.dumps(output, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(json.dumps({"error": str(exc), "sources": [PAGE, INDEX_PAGE], "diagnosticOnly": True}), file=sys.stderr)
        raise
