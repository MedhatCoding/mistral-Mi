/* عميل الذكاء الاصطناعي — بيتمش على /api/ai (المفتاح في Vercel بس، مش في المتصفح) */

export async function callAI(system: string, user: string): Promise<string> {
  const accessToken = typeof window !== "undefined" ? localStorage.getItem("egx_sync_access") || "" : "";
  const res = await fetch("/api/ai", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": "Bearer " + accessToken },
    body: JSON.stringify({ system, user }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j && j.error ? j.error : "HTTP " + res.status);
  return (j && j.text) || "";
}
