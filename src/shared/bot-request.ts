/**
 * Reads "create a new bot named X with these rules and skills" from the Elevate OS chat.
 * A plain parser, no model call: what it returns is only what the message said.
 * Nothing is invented. A missing title, description, rule, or skill stays empty.
 */

export type BotRequestSkill = {
  /** The name as written, such as "Greet callers". */
  name: string;
  /** Folder inside the new profile's skills/, such as greet-callers. */
  folder: string;
  /** The instructions as written. Empty when only a name was given. */
  instructions: string;
};

export type BotRequest = {
  displayName: string;
  slug: string;
  title: string;
  description: string;
  rules: string[];
  skills: BotRequestSkill[];
};

export type BotRequestParse = { ok: true; request: BotRequest } | { ok: false; error: string };

const TRIGGER =
  /^\s*(?:(?:hey|hi|ok|okay)\s+)?(?:my\s+bot[,:!]?\s+)?(?:please\s+)?(?:(?:can|could|would|will)\s+you\s+(?:please\s+)?)?(?:go\s+ahead\s+and\s+)?(?:create|make|build|set\s*up|add|spin\s+up|start)\s+(?:me\s+|us\s+)?(?:a\s+|an\s+|one\s+)?(?:new\s+)?(?:hermes\s+)?(?:bot|agent|assistant|profile)\b[ \t]*,?[ \t]*(?:(?:that\s+is\s+|which\s+is\s+)?(?:named|called)\b|(?:with\s+)?(?:the\s+)?name\s*(?::|is\b)?)\s*/i;

// "rules:", "with these rules", "and skills:", "title:", "titled", "description:"
const LABEL =
  /(?:^|(?<=[\s,.;!?]))(?:(?:and|also|plus)\s+)?(?:(?:with|give\s+it|it\s+has|using)\s+)?(?:(?:these|the\s+following|following|this|the)\s+)?(?:(rules?|skills?)\s*(?::|-\s|—|–|\bare\b|\bis\b)|(rules?|skills?)(?=\s*(?:\n|$))|(title|description|job|role|purpose)\s*(?::|—|–|\bis\b)|(titled)\b)/gi;

const NAME_END = /[,.;:!?\n(]|\s+(?:with|who|that|which|whose|to|and|as|for|titled|title|rules?|skills?|description)\b/i;
const SECRETISH =
  /Bearer\s+\S+|\bxox[bp]-[A-Za-z0-9-]{8,}|\bre_[A-Za-z0-9_]{8,}|\bsbp_[A-Za-z0-9_]{8,}|\b(?:sk|crsr|fk)-[A-Za-z0-9_-]{6,}|\bgh[pousr]_[A-Za-z0-9_]{8,}|\bgithub_pat_[A-Za-z0-9_]{8,}|eyJ[A-Za-z0-9_-]{20,}|\b[A-Z][A-Z0-9_]*(?:API_KEY|TOKEN|SECRET|PASSWORD)\s*=\s*\S+|\b(?:api[ _-]?key|password|passcode|secret|access[ _-]?token)\s*(?:is|=|:)\s*\S{6,}/i;

/** Lowercase profile id from a display name, such as "Front Desk" to front-desk. */
export function slugFromName(name: string): string {
  const base = name.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const stem = /^[a-z]/.test(base) ? base : `bot${base ? `-${base}` : ""}`;
  return stem.slice(0, 32).replace(/-+$/g, "");
}

/** First free id: front-desk, then front-desk-2, front-desk-3, and so on. */
export function nextFreeSlug(slug: string, taken: (candidate: string) => boolean): string {
  if (!taken(slug)) return slug;
  for (let n = 2; n < 100; n += 1) {
    const suffix = `-${n}`;
    const candidate = `${slug.slice(0, 32 - suffix.length).replace(/-+$/g, "")}${suffix}`;
    if (!taken(candidate)) return candidate;
  }
  return "";
}

// "create a new bot" with no name, or "make a bot with these rules": ask for the name instead of guessing.
const NAMELESS =
  /^\s*(?:please\s+)?(?:(?:can|could|would|will)\s+you\s+(?:please\s+)?)?(?:create|make|build|set\s*up|add|spin\s+up)\s+(?:me\s+)?(?:a\s+|an\s+)?(?:(?:new\s+(?:hermes\s+)?(?:bot|agent|profile)\b(?:\s+(?:for\s+me|please))?[.!?]?\s*$)|(?:new\s+)?(?:hermes\s+)?bot\s+with\s+(?:these\s+|the\s+following\s+|some\s+)?(?:rules|skills)\b)/i;

/** True when a message is asking Elevate OS to create a bot (named or not). */
export function looksLikeBotRequest(text: string): boolean {
  return TRIGGER.test(text) || NAMELESS.test(text);
}

/** True when the text holds something shaped like a key, token, or password. */
export function holdsSecret(text: string): boolean {
  return SECRETISH.test(text);
}

function unquote(value: string): string {
  const trimmed = value.trim();
  const match = trimmed.match(/^["'“”‘’`](.+?)["'“”‘’`]/);
  return match ? match[1].trim() : trimmed;
}

function cleanPiece(value: string): string {
  return value
    .replace(/^[\s,.;:—–-]+/, "")
    .replace(/[\s,;:—–-]+$/, "")
    .replace(/\s+(?:and|also|plus)$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function bullet(line: string): string {
  return line.replace(/^\s*(?:[-*•·]+|\d{1,2}[.)]|[a-z][.)](?=\s))\s*/i, "").trim();
}

/** Split a rules or skills section into items: one per line or bullet, or by semicolons. */
function items(section: string): string[] {
  const lines = section.split(/\r?\n/).map(bullet).map((line) => line.trim()).filter(Boolean);
  const parts = lines.length > 1 ? lines : (lines[0] ?? "").split(/\s*;\s*/);
  return parts.map((part) => cleanPiece(part).replace(/\.$/, "").trim()).filter(Boolean);
}

function skillFolder(name: string): string {
  const base = name.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return (base || "skill").slice(0, 48).replace(/-+$/g, "");
}

function parseSkill(item: string): BotRequestSkill | null {
  const text = item.trim();
  if (!text) return null;
  const split = text.match(/^(.{1,60}?)\s*(?::|—|–|\s-\s)\s*([\s\S]+)$/);
  let name = split ? unquote(split[1]) : "";
  let instructions = split ? split[2].trim() : "";
  if (!split) {
    if (text.length <= 60) name = unquote(text);
    else {
      name = text.split(/\s+/).slice(0, 4).join(" ");
      instructions = text;
    }
  }
  name = cleanPiece(name).replace(/^(?:a|an|the)\s+/i, "").replace(/\s+skill$/i, "");
  if (!name) return null;
  return { name: name.slice(0, 60), folder: skillFolder(name), instructions: instructions.slice(0, 4000) };
}

/**
 * Parse the request. Returns null when the message is not a create-bot request,
 * so the chat goes on to the brain as usual.
 */
export function parseBotRequest(text: string): BotRequestParse | null {
  const source = String(text ?? "").replace(/\r\n/g, "\n");
  const trigger = TRIGGER.exec(source);
  if (!trigger) {
    return NAMELESS.test(source)
      ? { ok: false, error: "What should the new bot be called? Say it like this: create a new bot named Front Desk with these rules: … and skills: …" }
      : null;
  }
  const rest = source.slice(trigger[0].length);
  if (!rest.trim()) return { ok: false, error: "Tell me the bot's name, such as: create a new bot named Front Desk." };
  const quoted = rest.match(/^\s*["'“‘`](.+?)["'”’`]/);
  let name: string;
  let tail: string;
  if (quoted) {
    name = quoted[1];
    tail = rest.slice(quoted[0].length);
  } else {
    const end = NAME_END.exec(rest);
    name = end ? rest.slice(0, end.index) : rest;
    tail = end ? rest.slice(end.index) : "";
  }
  name = name.replace(/\s+/g, " ").trim();
  if (!name || name.length > 40 || !/[A-Za-z0-9]/.test(name)) {
    return { ok: false, error: "Use a short bot name, 40 characters or fewer, such as Front Desk." };
  }
  const slug = slugFromName(name);
  if (!/^[a-z][a-z0-9_-]{0,31}$/.test(slug)) return { ok: false, error: "Use a bot name with letters, such as Front Desk." };

  const found: Array<{ kind: "rules" | "skills" | "title" | "description"; start: number; end: number }> = [];
  LABEL.lastIndex = 0;
  for (let match = LABEL.exec(tail); match; match = LABEL.exec(tail)) {
    const word = (match[1] || match[2] || match[3] || match[4] || "").toLowerCase();
    const kind = word.startsWith("rule") ? "rules"
      : word.startsWith("skill") ? "skills"
        : word === "title" || word === "titled" || word === "role" || word === "job" ? "title"
          : "description";
    // Only the first label of each kind opens a section; later mentions stay inside the text.
    if (found.some((item) => item.kind === kind)) continue;
    found.push({ kind, start: match.index, end: match.index + match[0].length });
    if (match[0].length === 0) LABEL.lastIndex += 1;
  }
  found.sort((a, b) => a.start - b.start);
  const section = (kind: string) => {
    const index = found.findIndex((item) => item.kind === kind);
    if (index < 0) return "";
    const next = found[index + 1];
    return tail.slice(found[index].end, next ? next.start : tail.length);
  };
  const lead = cleanPiece(tail.slice(0, found[0]?.start ?? tail.length));

  let title = cleanPiece(section("title").split(/[\n.;,]/)[0] ?? "");
  title = title.replace(/^(?:a|an|the|my|our)\s+/i, (word) => (/^(?:my|our)\s+/i.test(word) ? "" : word)).trim();
  if (title.length > 80) title = title.slice(0, 80).trim();

  let description = cleanPiece(section("description"));
  if (!description) {
    // "a bot named Scout that finds sale prices" keeps "Finds sale prices" as the job.
    const purpose = lead.match(/^(?:who|that|which|to|whose\s+job\s+is\s+to)\s+([\s\S]+)$/i);
    if (purpose) description = cleanPiece(purpose[1]);
    else {
      const asRole = lead.match(/^as\s+(?:a|an|the|my|our)?\s*([\s\S]+)$/i);
      if (asRole && !title) title = cleanPiece(asRole[1]).slice(0, 80);
    }
  }
  description = description.replace(/\.$/, "");
  if (description) description = description.charAt(0).toUpperCase() + description.slice(1);
  description = description.slice(0, 240);

  const rules = items(section("rules")).slice(0, 40).map((rule) => rule.slice(0, 600));
  const skills: BotRequestSkill[] = [];
  for (const item of items(section("skills")).slice(0, 20)) {
    const skill = parseSkill(item);
    if (!skill) continue;
    let folder = skill.folder;
    let n = 2;
    while (skills.some((other) => other.folder === folder)) {
      folder = `${skill.folder}-${n}`;
      n += 1;
    }
    skills.push({ ...skill, folder });
  }
  return { ok: true, request: { displayName: name, slug, title, description, rules, skills } };
}
