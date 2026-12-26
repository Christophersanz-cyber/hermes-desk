import type { ElevationSellerIntake, ElevationSellerIntakeAnswer } from "./elevation";

const CLIENT_INTAKE_LABELS = [
  "Company",
  "Contact",
  "Phone",
  "Industry",
  "Location",
  "Entity",
  "Looking for",
  "Years owned",
  "Premises",
  "Ownership",
  "Purchase split",
  "Revenue",
  "Amount",
  "Documents",
  "Goal",
  "Business",
  "Where",
  "Property",
] as const;

const SELLER_INTAKE_LABELS: Record<string, string> = {
  owner_role: "What the owner does",
  hours_per_week: "Owner hours per week",
  replacement_hire: "Replacement hire",
  family_on_payroll: "Family on payroll",
  family_work: "Family work",
  personal_expenses: "Personal expenses on the books",
  one_time_current: "One-time spend this year",
  one_time_prior: "One-time spend last year",
  owns_building: "Owns the building",
  related_rent: "Related-party rent",
  believed_market_rent: "Believed market rent",
  company_vehicles: "Company vehicles",
  other_notes: "Other notes",
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : value == null ? "" : String(value).trim();
}

export function parseClientIntakeDetail(detail: string): ElevationSellerIntakeAnswer[] {
  const source = detail.trim();
  if (!source) return [];
  const labels = [...CLIENT_INTAKE_LABELS].sort((a, b) => b.length - a.length);
  const pattern = new RegExp(`(?:^|\\.\\s+)(${labels.map((label) => label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")}):\\s*`, "g");
  const matches = [...source.matchAll(pattern)];
  if (!matches.length) return [{ label: "Submitted answers", value: source }];
  const answers: ElevationSellerIntakeAnswer[] = [];
  for (let index = 0; index < matches.length; index += 1) {
    const match = matches[index]!;
    const start = (match.index ?? 0) + match[0].length;
    const end = index + 1 < matches.length ? (matches[index + 1]!.index ?? source.length) : source.length;
    const value = source.slice(start, end).replace(/\.\s*$/, "").trim();
    if (value) answers.push({ label: match[1]!, value });
  }
  const firstIndex = matches[0]?.index ?? 0;
  if (firstIndex > 0) {
    const lead = source.slice(0, firstIndex).replace(/\.\s*$/, "").trim();
    if (lead) answers.unshift({ label: "Note", value: lead });
  }
  const last = answers[answers.length - 1];
  if (last && /Client intake interview\.?$/i.test(last.value)) {
    last.value = last.value.replace(/\s*Client intake interview\.?$/i, "").trim();
  }
  return answers.filter((row) => row.value);
}

export function parseSellerIntakeRecord(value: unknown): ElevationSellerIntakeAnswer[] {
  const record = asRecord(value);
  if (!record) return [];
  return Object.entries(SELLER_INTAKE_LABELS).flatMap(([key, label]) => {
    const answer = text(record[key]);
    return answer ? [{ label, value: answer }] : [];
  });
}

export function parseIntakeDraftRecord(value: unknown): ElevationSellerIntakeAnswer[] {
  const record = asRecord(value);
  if (!record) return [];
  const preferred = [
    ["lookingFor", "Goal"],
    ["looking_for", "Goal"],
    ["company", "Company"],
    ["contactName", "Contact"],
    ["contact_name", "Contact"],
    ["phone", "Phone"],
    ["industry", "Business"],
    ["location", "Where"],
    ["revenue", "Revenue"],
    ["amount", "Amount"],
    ["entity", "Entity"],
    ["yearsOwned", "Years owned"],
    ["years_owned", "Years owned"],
    ["premises", "Property"],
    ["documents", "Documents"],
  ] as const;
  const seen = new Set<string>();
  const answers: ElevationSellerIntakeAnswer[] = [];
  for (const [key, label] of preferred) {
    const answer = text(record[key]);
    if (!answer || seen.has(label)) continue;
    seen.add(label);
    answers.push({ label, value: answer });
  }
  return answers;
}

export function emptySellerIntake(): ElevationSellerIntake {
  return { submittedAt: null, source: "none", answers: [], detail: "" };
}
