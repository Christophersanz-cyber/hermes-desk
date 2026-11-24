import { load as parseYaml } from "js-yaml";

export type FrontmatterCheck = {
  ok: boolean;
  errors: string[];
  name: string;
  description: string;
  data: Record<string, unknown>;
};

const NAME = /^[A-Za-z0-9][A-Za-z0-9 _./-]{0,80}$/;

export function splitFrontmatter(text: string): { yaml: string | null; body: string } {
  const source = text.replace(/^\uFEFF/, "");
  if (!source.startsWith("---")) return { yaml: null, body: source };
  const match = /\n---\s*(?:\n|$)/.exec(source.slice(3));
  if (!match) return { yaml: null, body: source };
  const yaml = source.slice(3, match.index + 3);
  const body = source.slice(match.index + 3 + match[0].length);
  return { yaml, body };
}

export function validateSkillMarkdown(text: string): FrontmatterCheck {
  const errors: string[] = [];
  const { yaml } = splitFrontmatter(text);
  if (yaml === null) {
    return {
      ok: false,
      errors: ["Add frontmatter between --- lines, with name and description."],
      name: "",
      description: "",
      data: {},
    };
  }
  let data: Record<string, unknown> = {};
  try {
    const parsed = parseYaml(yaml);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      errors.push("Frontmatter must be a mapping of name and description.");
    } else {
      data = parsed as Record<string, unknown>;
    }
  } catch {
    errors.push("Frontmatter is not valid YAML.");
  }
  const name = typeof data.name === "string" ? data.name.trim() : "";
  const description = typeof data.description === "string" ? data.description.trim() : "";
  if (!name) errors.push("Frontmatter needs a name.");
  else if (!NAME.test(name)) errors.push("The skill name should be letters, numbers, spaces, or hyphens, up to 80 characters.");
  if (!description) errors.push("Frontmatter needs a description.");
  else if (description.length > 1024) errors.push("The description must be 1024 characters or fewer.");
  return { ok: errors.length === 0, errors, name, description, data };
}

export function skillDocument(name: string, description: string, title: string): string {
  const check = validateSkillMarkdown(`---\nname: ${JSON.stringify(name)}\ndescription: ${JSON.stringify(description)}\n---\n\n# ${title}\n`);
  if (!check.ok) throw new Error(check.errors.join(" "));
  return `---\nname: ${JSON.stringify(name)}\ndescription: ${JSON.stringify(description)}\n---\n\n# ${title}\n\n`;
}

export function replaceFrontmatterName(text: string, name: string): string {
  const source = text.replace(/^\uFEFF/, "");
  if (!source.startsWith("---")) return text;
  const match = /\n---\s*(?:\n|$)/.exec(source.slice(3));
  if (!match) return text;
  const yaml = source.slice(3, match.index + 3);
  const rest = source.slice(match.index + 3);
  const next = yaml.replace(/^name:.*$/m, `name: ${JSON.stringify(name)}`);
  return `---${next}${rest.startsWith("\n") ? rest : `\n${rest}`}`;
}
