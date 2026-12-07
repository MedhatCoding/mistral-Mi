# Sharia reference sources and operating rules

The application uses two external Sharia references selected by the project owner: Boubyan Capital's Sharia-reviewed quarterly Egypt list and the Egyptian Exchange's EGX33 Sharia Index constituents. The application records source membership and update dates; it does not replace either source with an internally generated ruling.

## 1. Boubyan Capital quarterly Sharia list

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

The official EGX stock-info response is the only source allowed to populate the EGX-listed security master. Its ISIN count must equal the returned row count. Boubyan and EGX33 memberships are reconciled independently to that master (ISIN first; exact ticker only when the reference has no ISIN). An unmatched or conflicting external row is stored in sourceReconciliationIssues and is never added as a synthetic TICKER identity. The generated snapshot is marked needs_reconciliation while any such issue remains, and the UI displays the issue queue separately from the official EGX-listed total. A miss is not evidence of delisting or non-compliance. Boubyan's dated availability statement and source names are retained for investigation; EDRs, preferred-share classes, ticker changes and incomplete feed coverage must be resolved against the EGX security register before claiming full reconciliation. EGX33 membership remains a separate index-membership field.

## 2. EGX33 Sharia Index

- Source: the official Egyptian Exchange EGX33 Sharia Index constituents feed and constituent page.
- The application accepts inclusion in the published EGX33 Sharia Index as an external Sharia reference, records the source snapshot and timestamp, and monitors changes in the constituents.
- EGX33 membership is recorded independently from Boubyan membership. A security present in both is shown as present in both; one source's membership is never attributed to the other.
- EGX33 is not treated as the complete universe of Egyptian securities that may appear in a Sharia-reviewed list; Boubyan-only securities remain in the combined reference universe.

EGX remains the authoritative source for the current listed-equity universe, ISINs, tickers, listing state, market data and official disclosure metadata.

## 3. Archived optional filing metadata: FinancialFilings

The collector uses the documented `GET https://api.financialreports.eu/filings/?countries=EG` endpoint and the `X-API-Key` header. Documentation: https://financialfilings.com/developers/reference/

This collector is retained as historical/optional research code only. It is not part of the scheduled trusted-reference workflow, does not determine the application's Sharia status, and is not required for the EGX33/Boubyan source-list monitoring. Do not enable it or add a paid API key for the current project scope.

Cost and access: the provider documents credits, rate limits and tiered access. The current collector retrieves filing metadata only; it does not automatically request Markdown or other content endpoints, which may incur additional credits (the documented Markdown endpoint is priced separately). Check the provider's current plan and remaining credits before enabling.

Any archived secondary filing metadata is non-authoritative and is not used to include or exclude securities from either Sharia reference.

## 4. Decision boundaries

- A Boubyan-list match means the security is included in that dated Boubyan Sharia-reviewed list edition.
- An EGX33 match means the security is included in the official EGX33 Sharia Index constituent snapshot.
- The two memberships are shown separately and are both accepted as external reference statuses by the application.
- Absence from both lists means only that the security is not present in either current reference snapshot; it is not an automatic non-compliance ruling.
- The application does not issue its own fatwa, and its former internal ratio screen is not part of the active classification or scheduled update process.
