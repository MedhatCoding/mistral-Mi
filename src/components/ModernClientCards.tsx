"use client";

import dynamic from "next/dynamic";

const ScannerCard = dynamic(() => import("@/components/ScannerCard"), { ssr: false });
const AiSummaryCard = dynamic(() => import("@/components/AiSummaryCard"), { ssr: false });

export default function ModernClientCards() {
  return (
    <>
      <ScannerCard />
      <AiSummaryCard />
    </>
  );
}
