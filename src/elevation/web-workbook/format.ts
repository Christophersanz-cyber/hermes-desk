export function formatPlain(cents: number | null): string {
  if (cents == null) return "—";
  return `${cents < 0 ? "-" : ""}${formatAbsDollars(cents)}`;
}

function formatAbsDollars(cents: number): string {
  const dollars = Math.abs(Math.trunc(cents / 100));
  return dollars.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export function parseDollarsToCents(raw: string): number | null {
  const cleaned = raw.trim().replace(/[$,\s]/g, "");
  if (!cleaned) return null;
  const dollars = Number(cleaned);
  if (!Number.isFinite(dollars)) return null;
  return Math.round(dollars * 100);
}

export function formatAuditTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).replace(",", "") + " ET";
}
