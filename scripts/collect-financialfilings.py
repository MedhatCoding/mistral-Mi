#!/usr/bin/env python3
"""Collect FinancialFilings metadata as an optional secondary source.

No document is treated as an official EGX filing merely because it appears
in this provider. ISIN matching against the current EGX universe is mandatory
before a record can be queued for further source verification.
"""
from __future__ import annotations
import json, os, urllib.parse, urllib.request
from datetime import datetime, timezone
from pathlib import Path

BASE = "https://api.financialreports.eu"
OUTPUT = Path("sharia-data/financialfilings-secondary-inbox.json")
EGX_FILE = Path("public/data/egx-listed-stocks.json")
PAGE_SIZE = 100
MAX_PAGES = 50

def request_json(url, api_key):
    req = urllib.request.Request(url, headers={
        "X-API-Key": api_key,
        "Accept": "application/json",
        "User-Agent": "MeAI-ShariaResearch/1.0",
    })
    with urllib.request.urlopen(req, timeout=45) as response:
        if response.status != 200:
            raise RuntimeError(f"FinancialFilings returned HTTP {response.status}")
        return json.loads(response.read().decode("utf-8"))

def rows_from_payload(payload):
    if isinstance(payload, list):
        return payload, None
    if isinstance(payload, dict):
        rows = payload.get("results", payload.get("data", []))
        if isinstance(rows, list):
            # Some API versions return nested one-element result arrays.
            flattened = []
            for row in rows:
                if isinstance(row, list):
                    flattened.extend(row)
                else:
                    flattened.append(row)
            return flattened, payload.get("next")
    raise ValueError("Unexpected FinancialFilings response shape")

def normalize_filing(row, egx_by_isin):
    company = row.get("company") or {}
    isins = [str(x).strip().upper() for x in company.get("isins", []) if x]
    matches = sorted({isin for isin in isins if isin in egx_by_isin})
    company_country = company.get("country_code")
    matched_rows = [egx_by_isin[x] for x in matches]
    return {
        "provider": "FinancialFilings",
        "providerFilingId": row.get("id"),
        "title": row.get("title"),
        "companyName": company.get("name"),
        "companyCountryCode": company_country,
        "companyId": company.get("id"),
        "providerIsins": isins,
        "matchedEgxIsins": matches,
        "matchedEgxTickers": sorted({x.get("ticker") for x in matched_rows if x.get("ticker")}),
        "egxMatchStatus": "matched_by_isin" if matches else "not_matched_by_isin",
        "filingType": (row.get("filing_type") or {}).get("code"),
        "filingTypeName": (row.get("filing_type") or {}).get("name"),
        "releaseDateTime": row.get("release_datetime"),
        "periodEndingDate": row.get("period_ending_date"),
        "fiscalYear": row.get("fiscal_year"),
        "fiscalPeriod": row.get("fiscal_period"),
        "processingStatus": row.get("processing_status"),
        "fileExtension": row.get("file_extension"),
        "documentUrl": row.get("document_url") or row.get("document"),
        "viewerUrl": row.get("viewer_url"),
        "proxyUrl": row.get("proxy_url"),
        "providerSource": row.get("source"),
        "secondarySourceOnly": True,
        "officialEgxVerified": False,
        "eligibleForRatioExtraction": False,
        "reviewStatus": "requires_official_egx_cross_check_and_accounting_review",
    }

def collect(api_key, egx_universe, fetch=request_json):
    egx_by_isin = {
        str(row.get("isin", "")).upper(): row
        for row in egx_universe.get("stocks", [])
        if row.get("isin")
    }
    if not egx_by_isin:
        raise ValueError("Current official EGX universe has no ISINs")
    query = urllib.parse.urlencode({
        "countries": "EG",
        "page": 1,
        "page_size": PAGE_SIZE,
        "ordering": "-release_datetime",
        "view": "full",
    })
    url = BASE + "/filings/?" + query
    all_rows = []
    for _ in range(MAX_PAGES):
        payload = fetch(url, api_key)
        rows, next_url = rows_from_payload(payload)
        if not rows:
            break
        all_rows.extend(rows)
        if next_url:
            parsed = urllib.parse.urlparse(next_url)
            if parsed.scheme != "https" or parsed.netloc != "api.financialreports.eu":
                raise ValueError("Provider pagination returned an unexpected host")
            url = next_url
        elif len(rows) < PAGE_SIZE:
            break
        else:
            parts = urllib.parse.urlsplit(url)
            params = urllib.parse.parse_qs(parts.query)
            page = int(params.get("page", ["1"])[0]) + 1
            params["page"] = [str(page)]
            url = urllib.parse.urlunsplit((parts.scheme, parts.netloc, parts.path, urllib.parse.urlencode(params, doseq=True), ""))
    else:
        raise RuntimeError(f"FinancialFilings pagination exceeded {MAX_PAGES} pages")
    records = [normalize_filing(row, egx_by_isin) for row in all_rows if isinstance(row, dict)]
    # Retain only Egypt issuer records; the endpoint filter is checked rather than trusted.
    records = [x for x in records if x["companyCountryCode"] == "EG"]
    return {
        "schemaVersion": 1,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "provider": "FinancialFilings",
        "providerApi": BASE + "/filings/",
        "providerDocumentation": "https://financialfilings.com/developers/reference/",
        "coverageFilter": {"countries": "EG"},
        "recordsFetched": len(records),
        "matchedCurrentEgxCount": sum(x["egxMatchStatus"] == "matched_by_isin" for x in records),
        "unmatchedProviderCount": sum(x["egxMatchStatus"] != "matched_by_isin" for x in records),
        "records": records,
        "safety": {
            "secondarySourceOnly": True,
            "officialEgxVerified": False,
            "eligibleForRatioExtraction": False,
            "automaticShariahApprovalEnabled": False,
            "note": "Metadata only. Before use, verify each filing against the EGX disclosure, ISIN, publication date, financial period, currency, statement scope and original document. Markdown/document retrieval may incur additional provider credits and is not fetched automatically."
        }
    }

def main():
    api_key = os.environ.get("FINANCIALFILINGS_API_KEY", "").strip()
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    if not api_key:
        result = {
            "schemaVersion": 1,
            "generatedAt": datetime.now(timezone.utc).isoformat(),
            "provider": "FinancialFilings",
            "status": "disabled_missing_api_key",
            "recordsFetched": 0,
            "records": [],
            "safety": {"secondarySourceOnly": True, "eligibleForRatioExtraction": False, "automaticShariahApprovalEnabled": False},
            "setup": "Add GitHub Actions secret FINANCIALFILINGS_API_KEY to enable the optional secondary metadata collector."
        }
    else:
        if not EGX_FILE.exists():
            raise RuntimeError("Official EGX universe missing; refusing to collect without ISIN reconciliation")
        egx = json.loads(EGX_FILE.read_text(encoding="utf-8"))
        result = collect(api_key, egx)
        result["status"] = "connected"
    OUTPUT.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"FinancialFilings status: {result['status']}; filings: {result.get('recordsFetched', 0)}; EGX ISIN matches: {result.get('matchedCurrentEgxCount', 0)}")

if __name__ == "__main__":
    main()
