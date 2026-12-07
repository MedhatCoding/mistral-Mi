"use client";

import { useEffect } from "react";
import dynamic from "next/dynamic";

const ScannerCard = dynamic(() => import("@/components/ScannerCard"), { ssr: false });
const AiSummaryCard = dynamic(() => import("@/components/AiSummaryCard"), { ssr: false });

export default function ModernClientCards() {
  useEffect(() => {
    try { localStorage.removeItem("egx_tg"); } catch {}
  }, []);
  return (
    <>
      <ScannerCard />
      <AiSummaryCard />
    </>
  );
}
