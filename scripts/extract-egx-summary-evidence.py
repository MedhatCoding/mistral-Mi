#!/usr/bin/env python3
"""Conservative extraction of explicitly stated headline figures from EGX summaries.

This output is supplemental evidence only. It is never a substitute for audited
financial statements and is never fed into AAOIFI ratio calculations.
"""
from __future__ import annotations
import json, re
from datetime import datetime, timezone
from pathlib import Path

INBOX = Path("sharia-data/disclosures-inbox.json")
OUT = Path("sharia-data/financial-summary-evidence.json")
DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789")
NUMBER = r"(?:\(?\s*-?\s*\d[\d,٬.٫ ]*\d\s*\)?|\(?\s*-?\s*\d\s*\)?)"
LABELS = {
    "net_profit": [
        re.compile(r"(?:صافي\s+الربح|net\s+profit)(?![^:]{0,45}(?:المقارنة|comparison))\s*[:：]\s*(" + NUMBER + r")", re.I),
    ],
    "net_loss": [
        re.compile(r"(?:صافي\s+الخسارة|net\s+loss)(?![^:]{0,45}(?:المقارنة|comparison))\s*[:：]\s*(" + NUMBER + r")", re.I),
    ],
    "revenue": [
        re.compile(r"(?:إجمالي\s+الإيرادات|اجمالي\s+الإيرادات|إيرادات\s+النشاط|total\s+revenue|revenue\s+from\s+operations)\s*[:：]\s*(" + NUMBER + r")", re.I),
    ],
}

def parse_number(token: str):
    raw = token.translate(DIGITS).replace("٬", ",").replace("٫", ".").strip()
    negative = raw.startswith("(") and raw.endswith(")")
    raw = raw.strip("()").replace(" ", "")
    if raw.count(",") and raw.count("."):
        if raw.rfind(".") > raw.rfind(","): raw = raw.replace(",", "")
        else: raw = raw.replace(".", "").replace(",", ".")
    elif "," in raw:
        tail = raw.rsplit(",", 1)[-1]
        raw = raw.replace(",", ".") if len(tail) in (1, 2) else raw.replace(",", "")
    try:
        value = float(raw)
        return -abs(value) if negative else value
    except ValueError:
        return None

def unit_scale(text: str):
    compact = re.sub(r"\\s+", "", text)
    if any(term in compact for term in ("بالالف", "بالألف", "بالآلف", "بالآلاف")):
        return 1000, "thousand"
    if re.search(r"(?:القيمة\s+بال[اأإآ]لف|بال[اأإآ]لف|بالآلاف|in\s+thousands|\b000s\b)", text, re.I):
        return 1000, "thousand"
    if re.search(r"(?:القيمة\s+بالمليون|بالمليون|بالملايين|in\s+millions)", text, re.I):
        return 1000000, "million"
    return None, None

def extract_record(record: dict):
    raw = str(record.get("rawSummary") or "")
    currency = record.get("currency")
    scale, scale_label = unit_scale(raw)
    candidates = []
    for metric, patterns in LABELS.items():
        matches = []
        for pattern in patterns:
            matches.extend(pattern.finditer(raw))
        for match in matches:
            token = match.group(1).strip()
            value = parse_number(token)
            if value is None: continue
            candidates.append({
                "metric": metric, "rawValue": token, "parsedValue": value,
                "normalizedValue": value * scale if scale is not None else None,
                "currency": currency if currency in ("EGP", "USD", "EUR") else None,
                "unitScale": scale_label,
                "unitStatus": "explicit_scale" if scale is not None else "missing_scale",
                "period": record.get("period"),
                "statementScope": record.get("statementScope"),
                "sourceDisclosureId": str(record.get("id") or ""),
                "sourceUrl": record.get("disclosureUrl") or record.get("sourceUrl"),
                "publishedAt": record.get("publishedAt"),
                "sourceRawText": raw[:3000],
                "extractionMethod": "conservative_label_regex_v1",
                "confidence": "medium" if scale is not None and currency else "low",
                "status": "needs_review",
                "eligibleForRatioCalculation": False,
            })
    # Conflicting repeated candidates for one metric are deliberately retained
    # but marked ambiguous rather than selecting one.
    counts = {}
    for item in candidates: counts[item["metric"]] = counts.get(item["metric"], 0) + 1
    for item in candidates:
        if counts[item["metric"]] > 1:
            item["status"] = "ambiguous_duplicate_metric"
            item["confidence"] = "low"
    return candidates

def main():
    data = json.loads(INBOX.read_text(encoding="utf-8"))
    records = []
    seen = set()
    for record in data.get("records", []):
        key = str(record.get("id") or "")
        if not key or key in seen: continue
        seen.add(key)
        values = extract_record(record)
        records.append({
            "disclosureId": key, "companySymbols": record.get("companySymbols", []),
            "isin": record.get("isin"), "sourceUrl": record.get("disclosureUrl") or record.get("sourceUrl"),
            "publishedAt": record.get("publishedAt"), "period": record.get("period"),
            "currency": record.get("currency"), "statementScope": record.get("statementScope"),
            "rawSummary": str(record.get("rawSummary") or "")[:3000],
            "candidateValues": values,
            "status": "needs_review" if values else "no_supported_headline_value",
            "reviewRequired": True,
            "fullFinancialStatements": False,
        })
    output = {
        "schemaVersion": 1, "generatedAt": datetime.now(timezone.utc).isoformat(),
        "source": "EGX official disclosure metadata rawSummary",
        "method": "Conservative label-based extraction; source summary only, not full statements",
        "recordsProcessed": len(records), "candidateValueCount": sum(len(x["candidateValues"]) for x in records),
        "records": records,
        "safety": {
            "supplementalEvidenceOnly": True, "officialDisclosureSource": True,
            "fullStatementsVerified": False, "eligibleForAaoifiRatios": False,
            "automaticShariaApproval": False,
            "reason": "Headline summaries do not provide the complete balance sheet, income statement, interest-bearing classifications, or market-cap denominator."
        }
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(output, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Summary evidence records: {len(records)}; candidate values: {output['candidateValueCount']}")

if __name__ == "__main__": main()
