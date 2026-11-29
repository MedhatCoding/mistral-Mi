"use client";

import dynamic from "next/dynamic";

const StrategyLab = dynamic(() => import("@/components/StrategyLab"), { ssr: false });
const QuantLab = dynamic(() => import("@/components/QuantLab"), { ssr: false });
const EngineCertCard = dynamic(() => import("@/components/EngineCertCard"), { ssr: false });

export default function LabWidgets() {
  return (
    <>
      <EngineCertCard />
      <StrategyLab />
      <QuantLab />
    </>
  );
}
