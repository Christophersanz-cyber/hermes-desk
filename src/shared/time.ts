const ZONE = /^[A-Za-z0-9_+-]{1,64}(?:\/[A-Za-z0-9_+-]{1,64}){0,2}$/;

export function timezoneAllowed(value: string): boolean {
  const zone = value.trim();
  if (zone === "system") return true;
  if (!ZONE.test(zone)) return false;
  try {
    Intl.DateTimeFormat("en-US", { timeZone: zone }).format(0);
    return true;
  } catch {
    return false;
  }
}

export function formatClock(iso: string | null, timezone: string, locale?: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const zone = timezoneAllowed(timezone) && timezone !== "system" ? timezone.trim() : undefined;
  return new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
    timeZone: zone,
  }).format(date);
}

export function timezoneLabel(timezone: string): string {
  const zone = timezone.trim();
  if (!zone || zone === "system" || !timezoneAllowed(zone)) return "this computer's clock";
  return zone;
}
