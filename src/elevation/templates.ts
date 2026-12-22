import { parseTemplateCategory, type TemplateCategory } from "../shared/elevation-templates";

export { parseTemplateCategory, TEMPLATE_CATEGORIES, templateCategoryLabel } from "../shared/elevation-templates";
export type { TemplateCategory } from "../shared/elevation-templates";

export const TEMPLATE_FILE_TYPES = new Set(["xlsx", "docx", "md", "pdf", "txt"]);
export const TEMPLATE_MAX_BYTES = 8_000_000;
export const TEMPLATE_TITLE_MAX = 120;
export const TEMPLATE_DESCRIPTION_MAX = 400;
export const TEMPLATE_FILE_NAME_MAX = 180;

export function templateExtension(name: string): string {
  return name.split(".").pop()?.toLowerCase() ?? "";
}

export function cleanTemplateLine(value: unknown, max: number): string {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

export function validateTemplateUpload(input: {
  title: string;
  description: string;
  category: string;
  fileName: string;
  bytes: { length: number };
}): { title: string; description: string; category: TemplateCategory; fileName: string } {
  const title = cleanTemplateLine(input.title, TEMPLATE_TITLE_MAX);
  const description = cleanTemplateLine(input.description, TEMPLATE_DESCRIPTION_MAX);
  const fileName = cleanTemplateLine(input.fileName, TEMPLATE_FILE_NAME_MAX);
  const category = parseTemplateCategory(input.category);
  if (!title) throw new Error("Each template needs a title.");
  if (!fileName || input.bytes.length < 1) throw new Error("Each template needs a file.");
  if (input.bytes.length > TEMPLATE_MAX_BYTES) throw new Error(`${fileName} is larger than 8 MB.`);
  if (!TEMPLATE_FILE_TYPES.has(templateExtension(fileName))) {
    throw new Error(`${fileName} must be xlsx, docx, md, pdf, or txt.`);
  }
  return { title, description, category, fileName };
}
