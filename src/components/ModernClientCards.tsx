"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";

const ScannerCard = dynamic(() => import("@/components/ScannerCard"), { ssr: false });
const AiSummaryCard = dynamic(() => import("@/components/AiSummaryCard"), { ssr: false });

export default function ModernClientCards() {
  const [accessToken, setAccessToken] = useState("");
  useEffect(() => {
    try {
      localStorage.removeItem("egx_tg");
      setAccessToken(localStorage.getItem("egx_sync_access") || "");
    } catch {}
  }, []);
  return (
    <>
      <div className="card">
        <div className="row-between">
          <h3>🔐 رمز الوصول الشخصي</h3>
          <span className="muted small">{accessToken.length >= 32 ? "مُعد على هذا الجهاز" : "مطلوب لتشغيل الذكاء الاصطناعي والمزامنة"}</span>
        </div>
        <input
          type="password"
          value={accessToken}
          autoComplete="off"
          placeholder="أدخل رمز الوصول الشخصي"
          onChange={e => {
            setAccessToken(e.target.value);
            try { localStorage.setItem("egx_sync_access", e.target.value); } catch {}
          }}
          style={{ width: "100%", maxWidth: 420 }}
        />
        <p className="muted small">أدخله مرة واحدة على كل جهاز. لا يُحفظ ضمن النسخة الاحتياطية.</p>
      </div>
      <ScannerCard />
      <AiSummaryCard />
    </>
  );
}
