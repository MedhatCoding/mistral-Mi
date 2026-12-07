# Sharia data sources and operating rules

## 1. Primary Sharia-list reference: Boubyan Capital

- Official source page: https://boubyancapital.com/brokerage/
- Current verified PDF snapshot: https://boubyancapital.com/media/filer_public/76/dd/76dda210-42c6-47a6-8ca5-73ea2507af50/egypt-list-q3-2026.pdf
- Snapshot issue date: 2026-11-22 (Q3 2026).
- The published document contains 111 numbered Egyptian Exchange company/security entries.
- The PDF says the list is approved by Boubyan Capital's Sharia Advisory Board.
- The black triangle marks companies stated by the source to operate in accordance with Sharia provisions. The green marking means a new entrant for that quarter; it is not a separate approval.
- The source is a third-party Sharia screening list, not an Egyptian regulator ruling and not a permanent certification.

The scheduled workflow checks the official brokerage page on EGX business days (06:15 UTC), discovers the Egypt PDF link, downloads it, and reconciles the extracted list against both the prior reviewed snapshot and the current official EGX ticker universe.

The sync accepts bounded, verifiable quarterly membership changes and records added/removed tickers. It fails closed and preserves the last good snapshot if fewer than 80 tickers are extracted, more than 30% of the prior membership changes, less than 70% of the prior list is retained, the PDF contains an unknown 4–5 letter uppercase token that may be a new ticker outside the current EGX universe, approval/date metadata is missing, the issue date moves backwards, membership changes appear without a newer issue date, or the Sharia triangle legend cannot be verified. This avoids silently dropping new securities or carrying forward stale source markers.

The PDF's triangle and new-entrant legends are read from the current document rather than treated as permanent hard-coded lists. The generated snapshot records source additions/removals; the combined Boubyan + EGX33 snapshot independently tracks each source, and the Sharia page displays the changed symbols after a comparison baseline exists. The first combined snapshot has no historical baseline; comparisons begin with the next successful run.

A Boubyan-list ticker not found in the latest EGX universe is flagged for reconciliation. It is not automatically labelled non-compliant or delisted. EGX33 membership remains a separate index-membership field.

## 2. Official Egyptian Exchange data

EGX remains the authoritative source for the current listed-equity universe, ISINs, tickers, listing state, market data and official disclosure metadata. EGX33 is recorded separately and must never be treated as the complete universe of Sharia-screened companies.

## 3. Optional secondary filing metadata: FinancialFilings

The collector uses the documented `GET https://api.financialreports.eu/filings/?countries=EG` endpoint and the `X-API-Key` header. Documentation: https://financialfilings.com/developers/reference/

To enable it:
1. Create an API key with FinancialFilings.
2. In GitHub, open the repository **Settings → Secrets and variables → Actions**.
3. Add a repository secret named `FINANCIALFILINGS_API_KEY`.
4. Re-run the **EGX financial extraction and evidence checks** workflow.

Do not paste the key into source code, commit it, or send it in chat. Without the secret, the workflow writes a clear `disabled_missing_api_key` status and continues.

Cost and access: the provider documents credits, rate limits and tiered access. The current collector retrieves filing metadata only; it does not automatically request Markdown or other content endpoints, which may incur additional credits (the documented Markdown endpoint is priced separately). Check the provider's current plan and remaining credits before enabling.

Every secondary filing is matched to the current EGX universe by exact ISIN. Name/ticker similarity alone is not enough. Even a matched filing remains `officialEgxVerified: false` and `eligibleForRatioExtraction: false` until its issuer, ISIN, date, period, currency, statement scope and underlying source document are checked against EGX. Secondary metadata never enters the AAOIFI ratio engine automatically.

## 4. Decision boundaries

- A Boubyan-list match is a dated source-list classification, not a permanent status.
- An EGX33 match means index membership only.
- A numerical AAOIFI screen is not a fatwa.
- Missing, stale, mismatched or unverified financial evidence remains incomplete.
- No automatic Sharia approval or fatwa is issued by this project.
