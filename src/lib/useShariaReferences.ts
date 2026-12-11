"use client";

import { useEffect, useMemo, useState } from "react";

type BoubyanSnapshot = {
  schemaVersion: number;
  totalCompanies: number;
  entries: { ticker: string }[];
};
type Egx33Snapshot = {
  schemaVersion: number;
  securityCount: number;
  distinctIsinCount: number;
  constituents: { ticker: string }[];
};

async function readSource<T>(path: string): Promise<T> {
  const response = await fetch(path, { cache: "no-store" });
  if (!response.ok) throw new Error("Reference source unavailable: " + path);
  return response.json() as Promise<T>;
}

export function useShariaReferences() {
  const [boubyanTickers, setBoubyanTickers] = useState<string[]>([]);
  const [egx33Tickers, setEgx33Tickers] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    Promise.allSettled([
      readSource<BoubyanSnapshot>("/data/boubyan-sharia-universe.json"),
      readSource<Egx33Snapshot>("/data/egx33-constituents.json"),
    ]).then(([boubyanResult, egx33Result]) => {
      if (!alive) return;
      if (boubyanResult.status === "fulfilled") {
        const data = boubyanResult.value;
        if (data.schemaVersion === 1 && Array.isArray(data.entries) &&
            data.totalCompanies === data.entries.length && data.entries.length >= 80) {
          setBoubyanTickers([...new Set(data.entries.map(x => String(x.ticker || "").trim().toUpperCase()).filter(Boolean))]);
        }
      }
      if (egx33Result.status === "fulfilled") {
        const data = egx33Result.value;
        if (data.schemaVersion === 2 && Array.isArray(data.constituents) &&
            data.securityCount === data.constituents.length &&
            data.distinctIsinCount === data.constituents.length) {
          setEgx33Tickers([...new Set(data.constituents.map(x => String(x.ticker || "").trim().toUpperCase()).filter(Boolean))]);
        }
      }
      setLoaded(true);
    });
    return () => { alive = false; };
  }, []);

  const boubyanSet = useMemo(() => new Set(boubyanTickers), [boubyanTickers]);
  const egx33Set = useMemo(() => new Set(egx33Tickers), [egx33Tickers]);
  const shariaTickers = useMemo(
    () => [...new Set([...boubyanTickers, ...egx33Tickers])].sort(),
    [boubyanTickers, egx33Tickers]
  );
  const shariaSet = useMemo(() => new Set(shariaTickers), [shariaTickers]);

  return { boubyanTickers, egx33Tickers, shariaTickers, boubyanSet, egx33Set, shariaSet, loaded };
}
