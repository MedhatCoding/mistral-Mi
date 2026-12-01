/* Server-side AI proxy with input bounds, same-origin checks and per-instance throttling. */
const WINDOW_MS = 60_000;
const MAX_REQUESTS = 12;
const requests = new Map<string, number[]>();

function allowedOrigin(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try {
    const actual = new URL(origin);
    const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
    return !!host && actual.host === host;
  } catch { return false; }
}

function rateLimited(req: Request) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const now = Date.now();
  const recent = (requests.get(ip) || []).filter(t => now - t < WINDOW_MS);
  if (recent.length >= MAX_REQUESTS) return true;
  recent.push(now);
  requests.set(ip, recent);
  return false;
}

export async function POST(req: Request) {
  if (!allowedOrigin(req)) return Response.json({ error: "مصدر الطلب غير مسموح" }, { status: 403 });
  if (rateLimited(req)) return Response.json({ error: "طلبات كثيرة؛ حاول بعد دقيقة" }, { status: 429 });
  // Enforce the limit on the actual body, not only Content-Length (which may be absent).
  let rawBody = "";
  try {
    rawBody = await req.text();
  } catch {
    return Response.json({ error: "تعذر قراءة الطلب" }, { status: 400 });
  }
  if (new TextEncoder().encode(rawBody).byteLength > 20_000) {
    return Response.json({ error: "حجم الطلب أكبر من المسموح" }, { status: 413 });
  }

  let body: { system?: string; user?: string } = {};
  try { body = JSON.parse(rawBody); } catch { return Response.json({ error: "JSON غير صالح" }, { status: 400 }); }
  if (typeof body.user !== "string" || !body.user.trim() || body.user.length > 12_000 ||
      (body.system != null && (typeof body.system !== "string" || body.system.length > 4_000))) {
    return Response.json({ error: "محتوى الطلب غير صالح أو طويل جدًا" }, { status: 400 });
  }

  const system = body.system || "أنت محلل أسهم محترف متخصص في البورصة المصرية.";
  const geminiKey = process.env.GEMINI_API_KEY;
  const mistralKey = process.env.LLM_API_KEY || process.env.MISTRAL_API_KEY;

  if (geminiKey) {
    try {
      const model = process.env.GEMINI_MODEL || "gemini-2.0-flash";
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 25_000);
      const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent?key=" + geminiKey, {
        method: "POST", signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: body.user }] }],
          generationConfig: { temperature: 0.4, maxOutputTokens: 1200 },
        }),
      }).finally(() => clearTimeout(timer));
      if (response.ok) {
        const data = await response.json();
        const result = data.candidates?.[0]?.content?.parts?.map((part: any) => part.text || "").join("") || "";
        if (result) return Response.json({ text: result, provider: "gemini" });
      }
    } catch {}
  }

  if (!mistralKey) {
    return Response.json({ error: geminiKey ? "تعذر Gemini ولا يوجد مفتاح احتياطي لـ Mistral" : "أضف GEMINI_API_KEY أو MISTRAL_API_KEY في Vercel" }, { status: 503 });
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25_000);
    const response = await fetch("https://api.mistral.ai/v1/chat/completions", {
      method: "POST", signal: controller.signal,
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + mistralKey },
      body: JSON.stringify({
        model: process.env.LLM_MODEL || "mistral-small-latest",
        messages: [{ role: "system", content: system }, { role: "user", content: body.user }],
        temperature: 0.4, max_tokens: 1200,
      }),
    }).finally(() => clearTimeout(timer));
    if (!response.ok) return Response.json({ error: "Mistral HTTP " + response.status }, { status: 502 });
    const data = await response.json();
    const result = data.choices?.[0]?.message?.content || "";
    if (!result) return Response.json({ error: "مزود الذكاء الاصطناعي لم يرجع نصًا" }, { status: 502 });
    return Response.json({ text: result, provider: "mistral" });
  } catch {
    return Response.json({ error: "تعذر الاتصال بمزود النموذج" }, { status: 502 });
  }
}
