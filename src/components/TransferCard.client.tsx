"use client";

import dynamic from "next/dynamic";

const TransferCard = dynamic(() => import("@/components/TransferCard"), { ssr: false });

export default function TransferCardClient() {
  return <TransferCard />;
}
