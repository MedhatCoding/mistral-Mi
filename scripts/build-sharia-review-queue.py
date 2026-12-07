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
        record_candidate_count = 0
        attachments = record.get("attachments", [])
        for attachment in attachments:
            for category, rows in attachment.get("candidateLineItems", {}).items():
                for row in rows:
                    record_candidate_count += 1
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

        # A filing with no extractable PDF evidence must still appear in the
        # queue. Otherwise an empty candidate list falsely looks like no work
        # is required even when every official attachment download failed.
        if record_candidate_count == 0:
            unavailable = [a for a in attachments if a.get("status") == "unavailable"]
            queue.append({
                "ticker": (record.get("companySymbols") or [None])[0],
                "isin": record.get("isin"),
                "companyName": record.get("title"),
                "financialPeriod": record.get("period"),
                "currency": record.get("currency"),
                "statementScope": record.get("statementScope"),
                "auditStatus": record.get("auditStatus"),
                "publishedAt": record.get("publishedAt"),
                "candidateField": "financial_statement_evidence_unavailable",
                "reviewMeaning": "obtain_and_verify_full_financial_statements_before_ratio_screening",
                "source": {
                    "url": record.get("disclosureUrl"),
                    "attachments": [
                        {
                            "url": a.get("url"),
                            "label": a.get("label"),
                            "status": a.get("status"),
                            "error": a.get("error"),
                        }
                        for a in attachments
                    ],
                },
                "blockers": [
                    "full_financial_statement_not_retrieved",
                    "headline_summary_is_insufficient_for_aaoifi_ratio_screen",
                ],
                "reviewStatus": "blocked_pending_source_retrieval" if unavailable else "pending_source_verification",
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
    candidate_count = sum(1 for item in queue if item.get("candidateField") != "financial_statement_evidence_unavailable")
    blocked_count = sum(1 for item in queue if item.get("reviewStatus") == "blocked_pending_source_retrieval")
    result = {
        "schemaVersion": 2,
        "generatedAt": __import__("datetime").datetime.now(__import__("datetime").timezone.utc).isoformat(),
        "sourceExtractionGeneratedAt": extraction.get("generatedAt"),
        "candidateCount": candidate_count,
        "reviewItemCount": len(queue),
        "pendingHumanReviewCount": len(queue),
        "blockedSourceCount": blocked_count,
        "financialDisclosureCount": len(extraction.get("records", [])),
        "pdfAttachmentCount": len(attachments),
        "pdfUnavailableCount": sum(1 for x in attachments if x.get("status") == "unavailable"),
        "ocrRequiredCount": sum(1 for x in attachments if x.get("error") == "pdf_has_no_extractable_text_ocr_required"),
        "downloadErrorCounts": errors,
        "items": queue,
        "automaticShariahApprovalEnabled": False,
        "note": "The queue includes both extracted candidate line items and filings blocked by unavailable full statements. Headline summaries and blocked records cannot enter the ratio engine until full source evidence is retrieved and reviewed.",
    }
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Financial evidence candidates awaiting review: {candidate_count}")
    print(f"Total human-review and blocked-source items: {len(queue)}")

if __name__ == "__main__":
    main()
