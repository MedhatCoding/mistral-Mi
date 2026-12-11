#!/usr/bin/env python3
"""Extract auditable candidate line items from official EGX PDF attachments.

This is an evidence-extraction stage, not a Sharia approval engine. It keeps
all numeric candidates with page/line evidence and refuses to choose a period,
unit, or ratio when the source is ambiguous.
"""
from __future__ import annotations

import json
import os
import re
import sys
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

INBOX = Path(os.getenv("EGX_DISCLOSURE_INBOX", "sharia-data/disclosures-inbox.json"))
OUT = Path(os.getenv("EGX_EXTRACTION_OUT", "financial-extraction.json"))
MAX_PDF_BYTES = 25 * 1024 * 1024

LABELS = {
    "total_revenue": [
        r"\btotal revenue\b", r"\brevenue from operations\b", r"\bnet sales\b",
        r"إجمالي الإيرادات", r"إيرادات النشاط", r"إجمالي المبيعات",
    ],
    "total_income": [
        r"\btotal income\b", r"\btotal operating income\b",
        r"إجمالي الدخل", r"إجمالي الإيراد",
    ],
    "non_permissible_income": [
        r"\bnon.?permissible income\b", r"\bnon.?compliant income\b",
        r"\bincome from prohibited activities\b", r"\bprohibited income\b",
        r"دخل غير جائز", r"إيرادات غير متوافقة", r"دخل من أنشطة محرمة",
    ],
    "interest_income": [
        r"\binterest income\b", r"\binterest revenue\b", r"إيرادات الفوائد",
        r"دخل الفوائد", r"عوائد الودائع",
    ],
    "interest_bearing_debt": [
        r"\bshort.?term borrowings\b", r"\blong.?term borrowings\b",
        r"\bbank loans\b", r"\bbank overdrafts\b", r"\binterest.?bearing loans\b",
        r"قروض بنكية", r"تسهيلات ائتمانية", r"قروض وتسهيلات",
        r"سحب على المكشوف",
    ],
    "interest_bearing_deposits": [
        r"\binterest.?bearing deposits\b", r"\btime deposits\b",
        r"\bdeposits at banks\b", r"ودائع لأجل", r"ودائع بفائدة",
    ],
}
COMPILED = {k: [re.compile(p, re.I) for p in v] for k, v in LABELS.items()}
ARABIC_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789")
NUM_RE = re.compile(r"(?<![A-Za-z])\(?-?\d[\d,٬.٫]*(?:\d)?\)?")

def normalize_digits(s: str) -> str:
    return s.translate(ARABIC_DIGITS).replace("٬", ",").replace("٫", ".")

def parse_number(token: str):
    raw = normalize_digits(token).strip().replace(" ", "")
    negative = raw.startswith("(") and raw.endswith(")")
    raw = raw.strip("()")
    if not raw:
        return None
    if "," in raw and "." in raw:
        if raw.rfind(".") > raw.rfind(","):
            raw = raw.replace(",", "")
        else:
            raw = raw.replace(".", "").replace(",", ".")
    elif "," in raw:
        tail = raw.rsplit(",", 1)[-1]
        raw = raw.replace(",", ".") if len(tail) in (1, 2) else raw.replace(",", "")
    try:
        value = float(raw)
        return -value if negative else value
    except ValueError:
        return None

def extract_numbers(line: str):
    found = []
    for match in NUM_RE.finditer(normalize_digits(line)):
        value = parse_number(match.group(0))
        if value is not None:
            found.append({"raw": match.group(0), "value": value})
    return found

def pdf_url_candidates(url: str):
    """Try the beta attachment host first, then the established official EGX host."""
    parsed = urllib.parse.urlparse(url)
    candidates = [url]
    if parsed.hostname == "beta.egx.com.eg":
        candidates.append(urllib.parse.urlunparse(parsed._replace(netloc="www.egx.com.eg")))
    return list(dict.fromkeys(candidates))


def pdf_text(url: str, page) -> tuple[str, str | None, str | None]:
    parsed = urllib.parse.urlparse(url)
    host = (parsed.hostname or "").lower()
    if parsed.scheme != "https" or not (host == "egx.com.eg" or host.endswith(".egx.com.eg")):
        return "", "attachment_host_not_official_egx", None

    errors = []
    for candidate_url in pdf_url_candidates(url):
        try:
            # APIRequestContext avoids browser CORS restrictions and uses the
            # browser context's cookies while preserving the official host.
            response = page.context.request.get(
                candidate_url,
                headers={"Referer": "https://beta.egx.com.eg/ar/media-center?tab=financials"},
                timeout=90000,
            )
            status = response.status
            if status != 200:
                errors.append(f"{urllib.parse.urlparse(candidate_url).hostname}:http_{status}")
                continue
            data = response.body()
            if len(data) > MAX_PDF_BYTES:
                return "", "pdf_exceeds_25mb_limit", candidate_url
            if not data.startswith(b"%PDF"):
                errors.append(f"{urllib.parse.urlparse(candidate_url).hostname}:not_pdf")
                continue
            try:
                import fitz
                document = fitz.open(stream=data, filetype="pdf")
                pages = [page_obj.get_text("text", sort=True) for page_obj in document]
                extracted = "\f".join(pages)
            except Exception as exc:
                errors.append(f"{urllib.parse.urlparse(candidate_url).hostname}:pdf_text_extraction_failed:{type(exc).__name__}")
                continue
            if len(extracted.strip()) < 80:
                return "", "pdf_has_no_extractable_text_ocr_required", candidate_url
            return extracted, None, candidate_url
        except Exception as exc:
            errors.append(f"{urllib.parse.urlparse(candidate_url).hostname}:{type(exc).__name__}:{str(exc)[:120]}")

    return "", "official_egx_pdf_unavailable:" + "|".join(errors), None

def collect_candidates(text: str):
    rows = {key: [] for key in LABELS}
    for page_no, page in enumerate(text.split("\f"), start=1):
        for line_no, line in enumerate(page.splitlines(), start=1):
            clean = " ".join(line.split())
            if len(clean) < 4:
                continue
            numbers = extract_numbers(clean)
            if not numbers:
                continue
            for key, patterns in COMPILED.items():
                if any(p.search(clean) for p in patterns):
                    rows[key].append({
                        "page": page_no,
                        "line": line_no,
                        "rawText": clean[:500],
                        "numericCandidates": numbers[:8],
                        "candidateCount": len(numbers),
                        "selectionStatus": "requires_period_and_unit_review",
                        "classificationStatus": (
                            "requires_interest_bearing_classification_review"
                            if key in ("interest_bearing_debt", "interest_bearing_deposits")
                            else "requires_sharia_income_classification_review"
                            if key in ("interest_income", "non_permissible_income")
                            else "requires_accounting_line_item_review"
                        ),
                    })
    return {k: v for k, v in rows.items() if v}

def main():
    from playwright.sync_api import sync_playwright
    if not INBOX.exists():
        raise SystemExit(f"Missing disclosure inbox: {INBOX}")
    inbox = json.loads(INBOX.read_text(encoding="utf-8"))
    records_out = []
    playwright_context = sync_playwright().start()
    browser = playwright_context.chromium.launch(headless=True)
    page = browser.new_page(locale="ar-EG")
    page.set_default_timeout(90000)
    page.goto("https://beta.egx.com.eg/ar/media-center?tab=financials", wait_until="domcontentloaded", timeout=90000)
    page.wait_for_timeout(2500)
    for record in inbox.get("records", []):
        attachment_results = []
        available_attachments = list(record.get("attachments", []))
        english = [a for a in available_attachments if re.search(r"english", str(a.get("label", "")), re.I)]
        ordered_attachments = english + [a for a in available_attachments if a not in english]
        for attachment in ordered_attachments:
            url = attachment.get("url", "")
            text, error, resolved_url = pdf_text(url, page)
            if error:
                attachment_results.append({
                    "url": url, "label": attachment.get("label"),
                    "status": "unavailable", "error": error,
                })
                continue
            candidates = collect_candidates(text)
            pages = text.split("\f")
            first_page = " ".join(pages[0].split())[:2500] if pages else ""
            unit_patterns = [
                r"EGP\s*(?:'000|thousand|thousands|million|millions)",
                r"USD\s*(?:'000|thousand|thousands|million|millions)",
                r"(?:بالألف|بالآلاف|بالمليون|بالملايين)",
                r"(?:جنيه مصري|دولار أمريكي|ألف جنيه|مليون جنيه)",
            ]
            unit_candidates = [p for p in unit_patterns if re.search(p, first_page, re.I)]
            attachment_results.append({
                "url": url, "resolvedUrl": resolved_url, "label": attachment.get("label"),
                "status": "extracted_candidate_lines" if candidates else "no_recognized_line_items",
                "pageCount": len(pages),
                "firstPageContext": first_page,
                "unitAndCurrencyCandidatePatterns": unit_candidates,
                "candidateLineItems": candidates,
                "sourceTextSha256": __import__("hashlib").sha256(text.encode("utf-8")).hexdigest(),
            })
            if candidates:
                break
        has_candidates = any(x.get("candidateLineItems") for x in attachment_results)
        records_out.append({
            "disclosureId": record.get("id"),
            "disclosureUrl": record.get("disclosureUrl") or record.get("sourceUrl"),
            "title": record.get("title"),
            "companySymbols": record.get("companySymbols", []),
            "isin": record.get("isin"),
            "currency": record.get("currency"),
            "period": record.get("period"),
            "statementScope": record.get("statementScope"),
            "auditStatus": record.get("auditStatus"),
            "publishedAt": record.get("publishedAt"),
            "attachments": attachment_results,
            "extractionStatus": "candidate_values_extracted_review_required" if has_candidates else "no_verifiable_financial_values",
            "marketCapitalization": None,
            "ratios": None,
            "screeningStatus": "insufficient_data",
            "approval": None,
            "reviewRequired": True,
        })
    browser.close()
    playwright_context.stop()
    result = {
        "schemaVersion": 1,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "sourceInbox": str(INBOX),
        "method": "PyMuPDF text extraction; label-based candidate extraction with page and line evidence",
        "recordsProcessed": len(records_out),
        "records": records_out,
        "screeningPolicy": {
            "reference": "AAOIFI Sharia Standard No. 21 (methodology reference only)",
            "automaticApprovalEnabled": False,
            "ratiosComputed": False,
            "reason": "Current-period selection, units, interest-bearing classification, market capitalization, full non-permissible income, and business-activity review are not independently verified.",
        },
    }
    OUT.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Financial extraction records: {len(records_out)}")
    print(f"Records with candidate line items: {sum(r['extractionStatus'] == 'candidate_values_extracted_review_required' for r in records_out)}")
    print(f"Output: {OUT}")

if __name__ == "__main__":
    main()
