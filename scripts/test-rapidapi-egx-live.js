"use strict";

const BASE_URL = "https://egx-live.p.rapidapi.com";
const HOST = process.env.RAPIDAPI_HOST || "egx-live.p.rapidapi.com";
const API_KEY = process.env.RAPIDAPI_KEY;
const SYMBOLS = (process.env.EGX_TEST_SYMBOLS || "COMI,FWRY,TMGH")
  .split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);

if (!API_KEY) {
  console.error("Missing RAPIDAPI_KEY. Add it as a GitHub Actions repository secret.");
  process.exit(2);
}

function pick(obj, keys) {
  for (const key of keys) if (obj?.[key] !== undefined && obj?.[key] !== null) return obj[key];
  return null;
}

async function main() {
  const report = {
    provider: "EGX Live via RapidAPI",
    checkedAt: new Date().toISOString(),
    endpoint: "/api/price/{symbol}",
    symbols: [],
    billing: {},
    note: "A successful HTTP response does not by itself prove real-time exchange freshness."
  };

  for (const symbol of SYMBOLS) {
    const url = new URL(`/api/price/${encodeURIComponent(symbol)}`, BASE_URL);
    const started = Date.now();
    try {
      const response = await fetch(url, {
        headers: {
          "X-RapidAPI-Key": API_KEY,
          "X-RapidAPI-Host": HOST,
          "Accept": "application/json"
        },
        signal: AbortSignal.timeout(15000)
      });
      const text = await response.text();
      let data;
      try { data = JSON.parse(text); } catch { data = { raw: text.slice(0, 500) }; }

      const quote = data?.data && typeof data.data === "object" ? data.data : data;
      const updatedAt = pick(quote, ["updated_at", "timestamp", "datetime", "time", "quote_timestamp"]);
      const parsed = updatedAt ? Date.parse(updatedAt) : NaN;
      const ageSeconds = Number.isFinite(parsed) ? Math.round((Date.now() - parsed) / 1000) : null;

      report.symbols.push({
        symbol,
        httpStatus: response.status,
        ok: response.ok,
        latencyMs: Date.now() - started,
        returnedSymbol: pick(quote, ["symbol", "ticker", "code"]),
        last: pick(quote, ["last", "price", "last_price", "current_price"]),
        open: pick(quote, ["open"]),
        high: pick(quote, ["high"]),
        low: pick(quote, ["low"]),
        prevClose: pick(quote, ["prev_close", "previous_close", "close_previous"]),
        bid: pick(quote, ["bid", "best_bid"]),
        ask: pick(quote, ["ask", "best_ask"]),
        volume: pick(quote, ["volume", "session_volume"]),
        updatedAt,
        quoteAgeSeconds: ageSeconds,
        error: response.ok ? null : (data?.message || data?.error || text.slice(0, 300))
      });

      for (const [header, key] of [
        ["x-ratelimit-requests-limit", "rateLimit"],
        ["x-ratelimit-requests-remaining", "rateRemaining"],
        ["x-ratelimit-requests-reset", "rateReset"],
        ["x-ratelimit-billing-requests-limit", "billingLimit"],
        ["x-ratelimit-billing-requests-remaining", "billingRemaining"]
      ]) {
        const value = response.headers.get(header);
        if (value !== null) report.billing[key] = value;
      }
    } catch (error) {
      report.symbols.push({ symbol, ok: false, error: error?.name === "TimeoutError" ? "Request timed out" : String(error?.message || error) });
    }
  }

  console.log(JSON.stringify(report, null, 2));
  if (report.symbols.every((item) => !item.ok)) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error?.message || String(error));
  process.exit(1);
});
