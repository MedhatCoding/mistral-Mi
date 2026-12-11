# Market data and recommendation policy

## Provider status (checked 2026-12-11)

| Provider | Published behavior | Project status | Allowed use |
|---|---|---|---|
| Mansa EGX | Free tier advertises 100 requests/day for personal projects; current pricing page does not establish a separate monthly cap. Provider describes periodic stock-price refresh with a 30-minute target cadence; it is not tick-by-tick. Redistribution rights are not included in the free tier. | Primary periodic source | Market overview only when the quote's own timestamp and Cairo trade date are present and validated. |
| OANOR EGX | Quote/index/screener endpoints state a 15-minute exchange delay. Quotes accept up to 20 tickers per request. The current API pricing FAQ lists 100 calls/month and 1 request/second for the free tier; obey X-RateLimit-*, X-Quota-* and Retry-After headers and confirm the account dashboard before enabling. | Disabled by default; opt-in only after account quota review | Delayed context only; never label as real-time. |
| EGXAPI | Public pricing page claims free real-time REST/WebSocket, all EGX listings and 3,000 requests/minute. Its public legal page labels the terms as a design draft with placeholder body text; upstream data origin, exchange redistribution rights, actual coverage, and live behavior remain unverified. | Unapproved / higher diligence required | Do not feed recommendations or paper trading until technical, legal, and per-symbol tests pass. |
| DataCedar | Free Explorer: seven days of one-minute bars, up to three symbols/request and 1 request/second; minute capture starts from the provider capture date and is not an exchange feed. | Optional near-current 1m bar collector; key required | Same-time volume baselines and intraday research signals only; not tick-by-tick real-time or execution-grade. |

## API budget

- The shared live relay is the only workflow that calls Mansa; the picks workflow consumes the published snapshot and must not make a second Mansa request.
- The live relay is scheduled every 30 minutes during the configured EGX window. It requests two Mansa pages per cycle: approximately 24 calls/day and about 528 calls in a 22-session month. Blind retries were removed; HTTP status and available rate-limit/quota headers are logged.
- OANOR is disabled by default and requires both `OANOR_ENABLED=true` and `OANOR_MONTHLY_BUDGET_APPROVED=true`. If enabled, requests are four index calls plus one quote request per missing-symbol batch of up to 20 symbols. With 22 missing symbols this is up to six calls per cycle, approximately 72/day and 1,584 per 22-session month. The FAQ's 100-call/month free quota would not cover this cadence; do not approve it unless the account dashboard confirms at least this quota plus retry headroom.
- OANOR's published pricing page and FAQ show inconsistent free quotas. Do not assume the larger quota. Review account usage and response headers before relying on a monthly budget.
- On 429 or quota exhaustion, workflows must not retry indefinitely or substitute an old quote as a current quote.

## Data integrity rules

1. A file creation/download timestamp is not a quote timestamp.
2. Each quote needs a provider timestamp and EGX trade date before it can qualify for an intraday context. The record distinguishes a trade timestamp from a provider snapshot timestamp; snapshot time proves feed refresh, not the exact last-trade time.
3. Quotes from a prior Cairo trade date are historical, even if the file was downloaded moments ago.
4. Missing source timestamps mean the quote is unverified and ineligible for intraday use.
5. Prefer price/last_price over close when a provider supplies both. Provider payload semantics still need confirmation against real authenticated responses.
6. Daily and swing calculations use completed daily candles only. A partial current-day candle is excluded.
7. Daily and swing recommendations are separate outputs. Swing candidates require at least 120 completed daily bars and trend alignment.
8. Intraday candidates are emitted only when the DataCedar 1m snapshot is enabled, the latest bar is at most three minutes old, three prior sessions are available, and cumulative volume is compared with the same elapsed session time. A missing/stale feed produces no signals.
9. Paper trading cannot act on missing or unverified quotes. It remains a simulation and is not a live execution system.
10. Real-time recommendations remain disabled until a provider proves timestamped trades, intraday bars, full symbol coverage, service reliability, and redistribution rights.

## Recommendation families

- End-of-day: daily OHLCV technical analysis using the latest completed EGX session.
- Swing: at least 120 completed daily candles, with longer trend alignment.
- One-minute-bar intraday: optional DataCedar research signals using same-time cumulative volume, opening-range breakout, VWAP, and turnover gates; disabled until a valid API key and fresh per-symbol bars are available.
- Real-time intraday: disabled pending a verified real-time feed.

A recommendation is not a guarantee or a probability of profit. Historical tests must include transaction costs, slippage, and out-of-sample validation before any confidence score is described as a success probability.
## External provider acceptance gate

EGXAPI must remain disabled until a real account key is tested against documented quote/trade/bar endpoints during EGX market hours, timestamps are compared against an independent trusted source for a representative set of liquid and illiquid symbols, all required symbols are covered, 429/quota behavior is handled, and the provider supplies acceptable data licensing/redistribution terms. A marketing claim of real-time delivery is not sufficient. DataCedar's free minute history is useful for research/backtesting but does not establish a live feed.


## Backtest method and limits

The recommendation generator runs a sequential walk-forward simulation on each displayed buy candidate. Each signal is calculated using data through that session only; entry is at the next session open; a same-day stop/target collision is resolved conservatively as a stop; positions for a ticker do not overlap; and the holding horizon is capped at 30 sessions.

The displayed scenario currently assumes 15 bps commission per side and 10 bps slippage per side. These are transparent placeholders, not verified brokerage or EGX fee schedules. They must be replaced with the user's actual broker charges before interpreting net performance. The output reports sample count, win rate, average/total net return, profit factor and maximum drawdown. Small samples should not be treated as evidence of a reliable edge. The simulation does not model partial fills, liquidity/market impact, price limits, suspensions, corporate actions, or intraday execution paths; daily OHLC can only approximate stop/target order within a candle.


## Candidate source review (2026-12-11)

EGXAPI remains unapproved despite its advertised free real-time plan. Its pricing page advertises 3,000 requests/minute, but the legal page still labels the Terms of Service body as placeholder copy, and its own sample dashboard/brand preview describes the EGX watchlist/index as delayed 15 minutes. This contradiction means the marketing claim is not enough to qualify it as a real-time feed.

DataCedar is suitable as a possible historical minute-bar source for testing intraday logic: Explorer is free, allows 1 request/second and 3 symbols/request, with 7 days of retained minute bars and one year of daily history. It explicitly states that minute capture begins from the collection start date, varies by symbol, and is not an exchange feed. It is not a replacement for a live EGX quote stream.


## Optional DataCedar minute-bar pipeline

The repository now includes an optional DataCedar Explorer collector. It requests the Boubyan + EGX33 union (currently about 120 unique symbols) in batches of three, so a complete scan is about 40 requests. It respects the free tier's 1 request/second admission, limits the request window to seven days, skips outside the Cairo EGX session, records provider rate-limit headers, and publishes a compressed snapshot to the `live` branch. A separate 5-minute workflow keeps this feed independent from the Mansa/OANOR quote cadence. At 54 five-minute scans in a 4.5-hour session, the planned maximum is about 2,160 requests per trading day; the published Explorer page states a 1 req/sec rate limit but does not state a daily/monthly request quota, so the workflow stops if a remaining-quota header reaches zero.

To enable it, create a free DataCedar API key and add it to GitHub repository Settings → Secrets and variables → Actions as `DATACEDAR_API_KEY`. Without that secret, the workflow publishes an explicit disabled state and the app does not invent intraday signals.

The signal engine requires a latest one-minute bar no older than three minutes, at least three previous sessions with opening coverage, same-time cumulative-volume comparison, a relative-volume threshold of 1.5x, a 0.5% session momentum threshold, an opening-range breakout, price above VWAP when available, and at least EGP 5 million cumulative turnover. This is a research-grade one-minute-bar signal, not an exchange tick feed or guaranteed executable quote. It remains separate from EOD and swing recommendations.
