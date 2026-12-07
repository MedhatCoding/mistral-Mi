"use client";

/* ☁️ المزامنة السحابية — كلمة سر واحدة بتحميك من ضياع البيانات للأبد
   التشفير AES-GCM على جهازك: السيرفر وGitHub ما بيشوفوا بياناتك أبدًا */

import { useEffect, useState } from "react";

/* كل إعداداتك وبياناتك (أي مفتاح egx_) — ما عدا الأسرار (توكنات ومفاتيح) دي عمرها ما بتسافر */
const SECRET_KEYS = new Set(["egx_tg", "egx_ghpat", "egx_ai_cfg", "egx_oanor", "egx_sync_access"]);

const backupKeys = () => {
  const out: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.indexOf("egx_") === 0 && !SECRET_KEYS.has(k)) out.push(k);
  }
  return out;
};

const b64 = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/\s/g, "")), c => c.charCodeAt(0));

async function deriveKey(pass: string, salt: Uint8Array, usages: KeyUsage[]) {
  const km = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: salt as BufferSource, iterations: 150000, hash: "SHA-256" },
    km, { name: "AES-GCM", length: 256 }, false, usages
  );
}

async function encryptBackup(pass: string, data: any) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(pass, salt, ["encrypt"]);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(data)));
  const out = new Uint8Array(16 + 12 + ct.byteLength);
  out.set(salt, 0); out.set(iv, 16); out.set(new Uint8Array(ct), 28);
  return b64(out.buffer as ArrayBuffer);
}

async function decryptBackup(pass: string, blob: string) {
  const raw = unb64(blob);
  if (raw.length < 29) throw new Error("النسخة المخزنة ناقصة");
  const key = await deriveKey(pass, raw.slice(0, 16), ["decrypt"]);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: raw.slice(16, 28) as BufferSource }, key, raw.slice(28) as BufferSource);
  return JSON.parse(new TextDecoder().decode(pt));
}

export default function SyncCard() {
  const [pass, setPass] = useState("");
  const [accessToken, setAccessToken] = useState("");
  useEffect(() => { try { setAccessToken(localStorage.getItem("egx_sync_access") || ""); } catch {} }, []);
  const [state, setState] = useState("");
  const [restore, setRestore] = useState("");
  const [busy, setBusy] = useState("");

  const buildBackup = () => {
    const o: any = { app: "mistral-Mi", v: 2, at: new Date().toISOString() };
    backupKeys().forEach(k => { try { const v = localStorage.getItem(k); if (v) o[k] = JSON.parse(v) } catch {} });
    return o;
  };

  const save = async () => {
    if (accessToken.length < 32) { setState("⚠️ أدخل رمز وصول المزامنة الذي أُعد في Vercel."); return }
    if (pass.length < 8) { setState("⚠️ الكلمة السرية قصيرة — خليها 8 حروف على الأقل؛ دي حمايتك الوحيدة."); return }
    setBusy("save"); setState("");
    try {
      const blob = await encryptBackup(pass, buildBackup());
      const r = await fetch("/api/sync", { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + accessToken }, body: JSON.stringify({ blob }) });
      const j = await r.json();
      if (!r.ok) throw new Error((j && j.error) || "HTTP " + r.status);
      try { localStorage.setItem("mmi_last_sync", j.at) } catch {}
      setState("✅ اترفعت المشفرة السحابة — أي جهاز بيكتب نفس الكلمة بيرجّع كل حاجة.");
    } catch (e: any) { setState("⚠️ " + ((e && e.message) || "فشل الرفع")); }
    setBusy("");
  };

  const pull = async () => {
    if (accessToken.length < 32) { setState("⚠️ أدخل رمز وصول المزامنة الذي أُعد في Vercel."); return }
    if (!pass) { setState("⚠️ اكتب كلمة السر الأول."); return }
    setBusy("pull"); setState("");
    try {
      const r = await fetch("/api/sync", { headers: { "Authorization": "Bearer " + accessToken }, cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error((j && j.error) || "HTTP " + r.status);
      if (!j || !j.blob) throw new Error("مفيش نسخة على السحابة لسه — ارفع واحدة الأول.");
      const data = await decryptBackup(pass, j.blob);
      let n = 0;
      Object.keys(data).forEach(k => { if (k.indexOf("egx_") === 0 && !SECRET_KEYS.has(k) && data[k] != null) { try { localStorage.setItem(k, JSON.stringify(data[k])); n++ } catch {} } });
      setState("✅ اترجعت كل حاجة (" + n + " عنصر) — حدّث الصفحة هتلاقي محفظتك زي ما كانت.");
    } catch (e: any) { setState("⚠️ " + ((e && e.message) || "فشل الاسترجاع")); }
    setBusy("");
  };

  return (
    <div className="card" style={{ borderColor: "rgba(34,211,165,.35)" }}>
      <h3>☁️ المزامنة السحابية — نسخة مشفرة ومحمية</h3>
      <p className="small muted" style={{ lineHeight: 1.8, margin: "6px 0 10px" }}>
        كل إعداداتك وبياناتك بتنقل: المحفظة والصناديق وسجل القرارات والتنبيهات والمتداول الوهمي وقاعدة الـ ML
        والمتابعة والتفضيلات — أي حاجة محفوظة على جهازك. بتتشفير على جهازك (AES-GCM) وترتفع مشفرة،
        ولا السيرفر ولا GitHub بيشوفوا أرقامك. الوصول للنسخة محمي برمز مستقل، ورمز الوصول نفسه لا يدخل النسخة الاحتياطية.
      </p>
      <div className="row" style={{ margin: "10px 0" }}>
        <input type="password" placeholder="رمز وصول المزامنة" value={accessToken} onChange={e => { setAccessToken(e.target.value); try { localStorage.setItem("egx_sync_access", e.target.value); } catch {} }} style={{ width: 240 }} autoComplete="off" />
        <input type="password" placeholder="كلمة السر السحابية (8+ حروف)" value={pass} onChange={e => setPass(e.target.value)} style={{ width: 220 }} autoComplete="new-password" />
        <button className="btn ok mini" onClick={save} disabled={busy === "save" || accessToken.length < 32}>{busy === "save" ? "⏳ بيرفع…" : "☁️ ارفع نسخة الآن"}</button>
        <button className="btn mini" onClick={pull} disabled={busy === "pull" || accessToken.length < 32}>{busy === "pull" ? "⏳ بيرجّع…" : "↩️ استرجاع من السحابة"}</button>
      </div>
      {state && <p className="small" style={{ color: state.indexOf("✅") === 0 ? "var(--green)" : "var(--amber)" }}>{state}</p>}
      <p className="small muted" style={{ marginTop: 8 }}>نصيحة: أدخل رمز الوصول نفسه على كل جهاز، واحفظه مع كلمة السر في مكان آمن. لو نسيت كلمة السر فلن يمكن فك التشفير.</p>
    </div>
  );
}
