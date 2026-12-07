#!/usr/bin/env python3
"""Collect FinancialFilings metadata as an optional secondary source.

No document is treated as an official EGX filing merely because it appears
in this provider. ISIN matching against the current EGX universe is mandatory
before a record can be queued for further source verification.
"""
from __future__ import annotations
import json, os, urllib.parse, urllib.request
from datetime import date, datetime, timezone
from pathlib import Path

BASE = "https://api.financialreports.eu"
OUTPUT = Path("sharia-data/financialfilings-secondary-inbox.json")
PREVIOUS = Path("sharia-data/previous-financialfilings-secondary-inbox.json")
EGX_FILE = Path("public/data/egx-listed-stocks.json")
PAGE_SIZE = 100  # Conservative per-request batch; continue via opaque cursor.
MAX_PAGES = 5  # Hard budget: at most 5 metadata-list credits per workflow run.

def request_json(url, api_key):
    req = urllib.request.Request(url, headers={
        "X-API-Key": api_key,
        "Accept": "application/json",
        "User-Agent": "MeAI-ShariaResearch/1.0",
    })
    try:
        with urllib.request.urlopen(req, timeout=45) as response:
            if response.status != 200:
                raise RuntimeError(f"FinancialFilings returned HTTP {response.status}")
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        # Include the provider's safe error message to make schema/parameter
        # failures diagnosable; never log request headers or the API key.
        detail = exc.read(4096).decode("utf-8", errors="replace").strip()
        raise RuntimeError(f"FinancialFilings returned HTTP {exc.code}: {detail[:1500]}") from exc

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
        "cursor": "",
        "page_size": PAGE_SIZE,
        "ordering": "-release_datetime",
        "view": "full",
    })
    url = BASE + "/filings/?" + query
    all_rows = []
    visited_urls = set()
    next_url = None
    for page_number in range(1, MAX_PAGES + 1):
        # Follow the provider's opaque cursor URL unchanged. Never synthesize
        # page numbers: offset pagination can repeat/overflow on large datasets.
        if url in visited_urls:
            raise RuntimeError("FinancialFilings pagination returned a repeated cursor URL")
        visited_urls.add(url)
        payload = fetch(url, api_key)
        rows, next_url = rows_from_payload(payload)
        all_rows.extend(rows)
        if not next_url:
            break
        parsed = urllib.parse.urlparse(next_url)
        if (
            parsed.scheme != "https"
            or parsed.netloc != "api.financialreports.eu"
            or parsed.path.rstrip("/") != "/filings"
        ):
            raise ValueError("Provider pagination returned an unexpected URL")
        url = next_url
    pagination_truncated = bool(next_url)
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
        "paginationTruncated": pagination_truncated,
        "maxListRequestsPerRun": MAX_PAGES,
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

def quota_fallback(exc):
    """Return a safe status document when the optional provider quota is exhausted."""
    message = str(exc)
    if "HTTP 429" not in message or "quota_limit_exceeded" not in message:
        return None
    return {
        "schemaVersion": 1,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "provider": "FinancialFilings",
        "status": "quota_exceeded",
        "recordsFetched": 0,
        "matchedCurrentEgxCount": 0,
        "unmatchedProviderCount": 0,
        "records": [],
        "safety": {
            "secondarySourceOnly": True,
            "officialEgxVerified": False,
            "eligibleForRatioExtraction": False,
            "automaticShariahApprovalEnabled": False,
            "note": "Optional secondary provider quota exhausted. Continue with official EGX sources; no FinancialFilings records are available in this run."
        },
        "providerError": "monthly_free_quota_exceeded",
        "retryAfter": "2027-01-01"
    }


def quota_cooldown(previous, today=None):
    """Skip billed metadata calls until the provider's published monthly reset."""
    if not isinstance(previous, dict) or previous.get("status") != "quota_exceeded":
        return None
    retry_after = previous.get("retryAfter")
    try:
        reset_date = date.fromisoformat(str(retry_after))
    except (TypeError, ValueError):
        return None
    today = today or datetime.now(timezone.utc).date()
    if today >= reset_date:
        return None
    result = dict(previous)
    result["generatedAt"] = datetime.now(timezone.utc).isoformat()
    result["requestSkippedDueToQuotaCooldown"] = True
    result["safety"] = dict(result.get("safety") or {})
    result["safety"]["note"] = (
        "No FinancialFilings request was made: the previous quota response says "
        f"the monthly allowance resets on {retry_after}. Official EGX collection continues."
    )
    return result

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
        previous = {}
        if PREVIOUS.exists():
            try:
                previous = json.loads(PREVIOUS.read_text(encoding="utf-8"))
            except Exception as exc:
                raise RuntimeError(f"Previous FinancialFilings quota state could not be read safely: {exc}")
        result = quota_cooldown(previous)
        if result is not None:
            print(f"FinancialFilings quota cooldown active until {result['retryAfter']}; no provider request made.")
        else:
            try:
                result = collect(api_key, egx)
                result["status"] = "connected"
            except RuntimeError as exc:
                result = quota_fallback(exc)
                if result is None:
                    raise
                print("WARNING: FinancialFilings monthly quota exhausted; continuing with official EGX sources.")
    OUTPUT.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"FinancialFilings status: {result['status']}; filings: {result.get('recordsFetched', 0)}; EGX ISIN matches: {result.get('matchedCurrentEgxCount', 0)}")

if __name__ == "__main__":
    main()
