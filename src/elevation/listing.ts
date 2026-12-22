/** BizBuySell listing fields. Character limits match the hosted Elevate Web OS field list. */

export const LISTING_FIELDS = [
  { key: "listing_headline", label: "Listing headline", max: 70 },
  { key: "business_description", label: "Business description", max: 4000 },
  { key: "reason_for_selling", label: "Reason for selling", max: 80 },
  { key: "facilities_copy", label: "Facilities", max: 1000 },
  { key: "support_training", label: "Support and training", max: 1000 },
  { key: "asking_price", label: "Asking price", max: 40 },
] as const;

export type ListingFieldKey = (typeof LISTING_FIELDS)[number]["key"];
export type ListingDraft = Record<ListingFieldKey, string>;

export const LISTING_ACTIVITY_KIND = "Listing";
export const LISTING_ACTIVITY_TITLE = "Listing draft";
export const LISTING_NEEDED = "Needed";

export function emptyListingDraft(): ListingDraft {
  return {
    listing_headline: "",
    business_description: "",
    reason_for_selling: "",
    facilities_copy: "",
    support_training: "",
    asking_price: "",
  };
}

export function clipListingValue(key: ListingFieldKey, value: string): string {
  const field = LISTING_FIELDS.find((item) => item.key === key);
  const max = field?.max ?? 4000;
  return value.replace(/\r/g, "").slice(0, max);
}

export function normalizeListingDraft(input: Partial<Record<string, string>> | null | undefined): ListingDraft {
  const next = emptyListingDraft();
  for (const field of LISTING_FIELDS) {
    next[field.key] = clipListingValue(field.key, String(input?.[field.key] ?? ""));
  }
  return next;
}

/** Hosted Elevate Web OS saves listing drafts as activity detail: "Label: value" lines. */
export function listingActivityDetail(draft: ListingDraft): string {
  return LISTING_FIELDS.map((field) => {
    const value = clipListingValue(field.key, draft[field.key] ?? "").trim();
    return value ? `${field.label}: ${value}` : "";
  }).filter(Boolean).join("\n");
}

export function parseListingActivityDetail(detail: string | null | undefined): ListingDraft {
  const draft = emptyListingDraft();
  if (!detail?.trim()) return draft;
  const trimmed = detail.trim();
  if (trimmed.startsWith("{")) {
    try {
      return normalizeListingDraft(JSON.parse(trimmed) as Record<string, string>);
    } catch {
      /* fall through to labelled lines */
    }
  }
  const labels = LISTING_FIELDS.map((field) => field.label);
  let current: ListingFieldKey | null = null;
  for (const rawLine of trimmed.split("\n")) {
    const line = rawLine.replace(/\r/g, "");
    const hit = LISTING_FIELDS.find((field) => line.startsWith(`${field.label}:`));
    if (hit) {
      current = hit.key;
      draft[hit.key] = clipListingValue(hit.key, line.slice(hit.label.length + 1).trim());
      continue;
    }
    if (current && !labels.some((label) => line.startsWith(`${label}:`))) {
      draft[current] = clipListingValue(current, `${draft[current]}\n${line}`.trim());
    }
  }
  return draft;
}

export function listingPastePack(draft: ListingDraft): string {
  return LISTING_FIELDS.map((field) => {
    const value = clipListingValue(field.key, draft[field.key] ?? "").trim();
    return `${field.label}\n${value || LISTING_NEEDED}`;
  }).join("\n\n");
}

export function listingFieldCount(value: string, max: number): { used: number; max: number; over: boolean } {
  const used = value.length;
  return { used, max, over: used > max };
}

export function listingStatus(draft: ListingDraft): "empty" | "started" | "complete" {
  const filled = LISTING_FIELDS.filter((field) => draft[field.key].trim()).length;
  if (filled === 0) return "empty";
  if (filled === LISTING_FIELDS.length) return "complete";
  return "started";
}
