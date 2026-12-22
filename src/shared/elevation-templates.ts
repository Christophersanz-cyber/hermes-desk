export const TEMPLATE_CATEGORIES = [
  { value: "checklist", label: "Checklist" },
  { value: "form", label: "Form" },
  { value: "guide", label: "Guide" },
  { value: "workbook", label: "Workbook" },
] as const;

export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number]["value"];

export function parseTemplateCategory(value: unknown): TemplateCategory {
  return TEMPLATE_CATEGORIES.some((item) => item.value === value) ? (value as TemplateCategory) : "form";
}

export function templateCategoryLabel(category: string): string {
  return TEMPLATE_CATEGORIES.find((item) => item.value === category)?.label ?? "Template";
}
