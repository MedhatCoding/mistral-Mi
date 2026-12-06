#!/usr/bin/env python3
"""Build a human-review queue from extracted official EGX filing evidence."""
from __future__ import annotations
import json
from pathlib import Path

INPUT = Path("financial-extraction.json")
OUTPUT = Path("sharia-data/screening-review-queue.json")
REVIEW_FIELDS = {
    "total_income": "total_income_candidate",
    "total_revenue": "revenue_candidate_not_automatically_substituted_for_total_income",
    "non_permissible_income": "prohibited_income_candidate",
    "interest_income": "interest_income_candidate",
    "interest_bearing_debt": "debt_candidate_requires_interest_bearing_classification",
    "interest_bearing_deposits": "deposit_candidate_requires_interest_taking_classification",
}

def build_queue(extraction):
    queue = []
    for record in extraction.get("records", []):
        for attachment in record.get("attachments", []):
            for category, rows in attachment.get("candidateLineItems", {}).items():
                for row in rows:
                    queue.append({
                        "ticker": (record.get("companySymbols") or [None])[0],
                        "isin": record.get("isin"),
                        "companyName": record.get("title"),
                        "financialPeriod": record.get("period"),
                        "currency": record.get("currency"),
                        "statementScope": record.get("statementScope"),
                        "auditStatus": record.get("auditStatus"),
                        "publishedAt": record.get("publishedAt"),
                        "candidateField": category,
                        "reviewMeaning": REVIEW_FIELDS.get(category, "accounting_line_item_candidate"),
                        "source": {
                            "url": attachment.get("url"),
                            "label": attachment.get("label"),
                            "page": row.get("page"),
                            "line": row.get("line"),
                            "rawText": row.get("rawText"),
                            "numericCandidates": row.get("numericCandidates", []),
                            "sourceTextSha256": attachment.get("sourceTextSha256"),
                        },
                        "reviewStatus": "pending_human_verification",
                        "verifiedValue": None,
                        "humanVerified": False,
                        "canFeedRatioEngine": False,
                    })
    return queue

def main():
    if not INPUT.exists():
        raise SystemExit(f"Missing extraction evidence: {INPUT}")
    extraction = json.loads(INPUT.read_text(encoding="utf-8"))
    queue = build_queue(extraction)
    attachments = [
        attachment
        for record in extraction.get("records", [])
        for attachment in record.get("attachments", [])
    ]
    errors = {}
    for attachment in attachments:
        error = attachment.get("error")
        if error:
            errors[error] = errors.get(error, 0) + 1
    result = {
        "schemaVersion": 1,
        "generatedAt": __import__("datetime").datetime.now(__import__("datetime").timezone.utc).isoformat(),
        "sourceExtractionGeneratedAt": extraction.get("generatedAt"),
        "candidateCount": len(queue),
        "pendingHumanReviewCount": len(queue),
        "financialDisclosureCount": len(extraction.get("records", [])),
        "pdfAttachmentCount": len(attachments),
        "pdfUnavailableCount": sum(1 for x in attachments if x.get("status") == "unavailable"),
        "ocrRequiredCount": sum(1 for x in attachments if x.get("error") == "pdf_has_no_extractable_text_ocr_required"),
        "downloadErrorCounts": errors,
        "items": queue,
        "automaticShariahApprovalEnabled": False,
        "note": "Candidates preserve official PDF page/line evidence. They are not verified accounting values and cannot enter the ratio engine until reviewed and confirmed.",
    }
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Financial evidence candidates awaiting review: {len(queue)}")

if __name__ == "__main__":
    main()
