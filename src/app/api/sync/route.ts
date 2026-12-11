/* ☁️ مزامنة سحابية للنسخة الاحتياطية — ملف واحد مشفر على فرع cloud في المستودع
   المفتاح = كلمة سر المستخدم (تشتق وتشفير على جهازه) — السيرفر بيلاقي نص مشفر مش بيفهمه
   متغيرات Vercel المطلوبة: SYNC_ACCESS_TOKEN للمصادقة وGITHUB_TOKEN (Fine-grained، صلاحية Contents: Read+Write على mistral-Mi فقط) */
const OWNER = "MedhatCoding";
const REPO = "mistral-Mi";
const BRANCH = "cloud";
const PATH = "backup.enc";

const gh = (path: string, init?: RequestInit) =>
  fetch("https://api.github.com" + path, {
    ...init,
    headers: {
      "Authorization": "Bearer " + process.env.GITHUB_TOKEN,
      "Accept": "application/vnd.github+json",
      "Content-Type": "application/json",
      ...(init && init.headers),
    },
  });

async function ensureBranch() {
  const ref = await gh("/repos/" + OWNER + "/" + REPO + "/git/ref/heads/" + BRANCH);
  if (ref.ok) return;
  const mainRef = await gh("/repos/" + OWNER + "/" + REPO + "/git/ref/heads/main");
  if (!mainRef.ok) throw new Error("تعذر قراءة الفرع الرئيسي");
  const mainSha = (await mainRef.json()).object.sha;
  await gh("/repos/" + OWNER + "/" + REPO + "/git/refs", {
    method: "POST",
    body: JSON.stringify({ ref: "refs/heads/" + BRANCH, sha: mainSha }),
  });
}

function authorize(req: Request) {
  const expected = process.env.SYNC_ACCESS_TOKEN;
  if (!expected) return Response.json({ error: "المزامنة متوقفة — أضف SYNC_ACCESS_TOKEN في إعدادات Vercel" }, { status: 503 });
  if (req.headers.get("authorization") !== "Bearer " + expected) {
    return Response.json({ error: "رمز وصول المزامنة غير صحيح" }, { status: 401 });
  }
  return null;
}

export async function GET(req: Request) {
  const denied = authorize(req);
  if (denied) return denied;
  const token = process.env.GITHUB_TOKEN;
  if (!token) return Response.json({ error: "المزامنة مش مفعلة — أضف GITHUB_TOKEN في إعدادات Vercel" }, { status: 503 });
  const r = await gh("/repos/" + OWNER + "/" + REPO + "/contents/" + PATH + "?ref=" + BRANCH);
  if (!r.ok) return Response.json({ blob: null });
  const j = await r.json();
  return Response.json({ blob: j.content ? Buffer.from(j.content, "base64").toString("utf8") : null }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  const denied = authorize(req);
  if (denied) return denied;
  const token = process.env.GITHUB_TOKEN;
  if (!token) return Response.json({ error: "المزامنة مش مفعلة — أضف GITHUB_TOKEN في إعدادات Vercel" }, { status: 503 });
  let body: { blob?: string } = {};
  try { body = await req.json() } catch {}
  if (!body.blob || body.blob.length < 50 || body.blob.length > 2_000_000 || !/^[A-Za-z0-9+/=\r\n]+$/.test(body.blob)) {
    return Response.json({ error: "النسخة المشفرة مش صالحة" }, { status: 400 });
  }
  try {
    await ensureBranch();
    const cur = await gh("/repos/" + OWNER + "/" + REPO + "/contents/" + PATH + "?ref=" + BRANCH);
    const payload: any = {
      message: "☁️ مزامنة نسخة احتياطية مشفرة",
      content: Buffer.from(body.blob, "utf8").toString("base64"),
      branch: BRANCH,
    };
    if (cur.ok) payload.sha = (await cur.json()).sha;
    const up = await gh("/repos/" + OWNER + "/" + REPO + "/contents/" + PATH, { method: "PUT", body: JSON.stringify(payload) });
    if (!up.ok) return Response.json({ error: "GitHub رفض الرفع (" + up.status + ")" }, { status: 502 });
    return Response.json({ ok: true, at: new Date().toISOString() });
  } catch (e: any) {
    return Response.json({ error: e && e.message ? e.message : "فشل الرفع" }, { status: 502 });
  }
}
