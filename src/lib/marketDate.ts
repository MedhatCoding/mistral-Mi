/* EGX session date helper: Egypt trades Sunday–Thursday, with a 10:00 Cairo open. */
export function expectedEgxTradeDate(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit",
    weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).formatToParts(now);
  const get = (type: string) => parts.find(part => part.type === type)?.value || "";
  const year = Number(get("year")), month = Number(get("month")), day = Number(get("day"));
  const weekday = get("weekday");
  const hour = Number(get("hour"));
  const minute = Number(get("minute"));
  const date = new Date(Date.UTC(year, month - 1, day));
  if (weekday === "Fri" || weekday === "Sat" || (hour < 10 || (hour === 10 && minute === 0))) {
    date.setUTCDate(date.getUTCDate() - 1);
    while (date.getUTCDay() === 5 || date.getUTCDay() === 6) date.setUTCDate(date.getUTCDate() - 1);
  }
  return date.toISOString().slice(0, 10);
}

export function isExpectedEgxTradeDate(value?: string | null, now = new Date()): boolean {
  return !!value && value.slice(0, 10) === expectedEgxTradeDate(now);
}
