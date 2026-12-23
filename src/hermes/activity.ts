import { THINKING_TEXT, liveStatusText } from "../shared/live-status";
import { redact } from "./redact";

/**
 * The live "what is the bot doing right now" line.
 *
 * Every line here comes from a real event the brain reported: a Hermes gateway tool event, a
 * Claude Code stream-json tool_use, a Codex --json item, or a Grok Build tool call. When a brain
 * reports nothing, the chat shows THINKING. Nothing in this file makes up a step or rotates
 * canned messages.
 */
export const THINKING = THINKING_TEXT;

export type ActivityBrain = "claude" | "chatgpt" | "grok";

const LINE_MAX = 72;
const ARG_MAX = 44;

/** Strip secrets, env values and long opaque tokens from text that is about to be shown. */
export function scrubActivity(value: string): string {
  return redact(value)
    // Any env assignment (FOO=bar, export FOO="bar", $env:FOO='bar') shows the name only.
    .replace(/(\$env:)?\b([A-Z_][A-Z0-9_]{1,})=("[^"]*"|'[^']*'|\S+)/g, (_match, ps: string | undefined, name: string) => `${ps ?? ""}${name}=[redacted]`)
    // "token: abc", "password=abc", "--api-key abc", "Authorization: Basic abc".
    .replace(/((?:api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|token|secret|password|passwd|authorization)["']?\s*[:=]\s*|--(?:api[_-]?key|token|password|secret)\s+)(?:(?:basic|bearer)\s+)?("[^"]+"|'[^']+'|[^\s,;}]+)/gi, (_match, label: string) => `${label}[redacted]`)
    // Long opaque strings (keys, hashes, JWT pieces) without path separators.
    .replace(/[A-Za-z0-9_+=-]{32,}/g, (match) => (/[0-9]/.test(match) && /[A-Za-z]/.test(match) ? "[redacted]" : match));
}

function squash(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function clip(text: string, max: number): string {
  // Scrub before cutting, so half a secret never survives the cut.
  const clean = squash(scrubActivity(text));
  if (clean.length <= max) return clean;
  return `${clean.slice(0, Math.max(1, max - 1)).trimEnd()}…`;
}

/** The final shown line: scrubbed, one line, short, ending in an ellipsis. */
export function finishLine(text: string): string {
  const clean = clip(scrubActivity(text).replace(/…+$/, "").replace(/\.\.\.$/, ""), LINE_MAX - 1);
  if (!clean) return "";
  return clean.endsWith("…") ? clean : `${clean}…`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  if (typeof value === "string" && value.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
    } catch {
      return null;
    }
  }
  return null;
}

function pick(args: unknown, keys: string[]): string {
  const row = asRecord(args);
  if (!row) return "";
  for (const key of keys) {
    const value = row[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (Array.isArray(value) && typeof value[0] === "string" && value[0].trim()) return value.join(" ").trim();
  }
  return "";
}

function fileName(value: string): string {
  const clean = value.trim().replace(/[\\/]+$/, "");
  return clean.split(/[\\/]/).pop() || clean;
}

function host(value: string): string {
  try {
    return new URL(value).host || value;
  } catch {
    return value;
  }
}

/** A shell command as it would read to a person: no "bash -lc" wrapper, no outer quotes. */
export function plainCommand(command: string): string {
  let text = command.trim();
  const wrapped = /^(?:\S*[\\/])?(?:bash|zsh|sh|pwsh|powershell)(?:\.exe)?\s+(?:-NoProfile\s+)?(?:-lc|-c|-Command)\s+([\s\S]+)$/i.exec(text);
  if (wrapped) text = wrapped[1].trim();
  if ((text.startsWith("'") && text.endsWith("'")) || (text.startsWith('"') && text.endsWith('"'))) text = text.slice(1, -1);
  return squash(text);
}

const quoted = (value: string) => `“${clip(value, ARG_MAX)}”`;

/** A friendly line for a tool call; unknown tools read "Using <tool>…". */
export function toolActivity(rawName: unknown, args?: unknown): string {
  const full = String(rawName ?? "").trim();
  if (!full) return "";
  const parts = full.split(/__|\.|\//).filter(Boolean);
  const name = (parts.at(-1) || full).toLowerCase();
  const all = full.toLowerCase();
  const text = typeof args === "string" && !asRecord(args) ? args.trim() : "";
  const command = pick(args, ["command", "cmd", "script", "code"]) || (text && /^(terminal|bash|shell)/.test(name) ? text : "");
  const filePath = pick(args, ["file_path", "path", "file", "filePath", "filename", "notebook_path", "target_file"]);
  const query = pick(args, ["query", "q", "pattern", "search", "search_term", "regex", "keywords"]);
  const url = pick(args, ["url", "uri", "href"]);
  const line = (() => {
    if (/^(bash|shell|terminal|exec|exec_command|run|run_command|execute_command|local_shell|run_terminal_cmd|powershell|cmd)$/.test(name)) {
      return command ? `Running: ${clip(plainCommand(command), ARG_MAX)}` : "Running a command";
    }
    if (/^(execute_code|code_interpreter|python|run_code)$/.test(name)) return "Running code";
    if (/^(read|read_file|view|view_file|cat|open_file|file_read|notebookread|read_text_file)$/.test(name)) {
      return filePath ? `Reading ${clip(fileName(filePath), ARG_MAX)}` : "Reading a file";
    }
    if (/^(write|write_file|create_file|file_write)$/.test(name)) return filePath ? `Writing ${clip(fileName(filePath), ARG_MAX)}` : "Writing a file";
    if (/^(edit|multiedit|edit_file|str_replace|str_replace_editor|str_replace_based_edit_tool|apply_patch|patch|notebookedit|search_replace)$/.test(name)) {
      return filePath ? `Editing ${clip(fileName(filePath), ARG_MAX)}` : "Editing a file";
    }
    if (/^(grep|search_files|codebase_search|rg|ripgrep)$/.test(name)) return query ? `Searching files for ${quoted(query)}` : "Searching files";
    if (/^(glob|ls|list_dir|list_files|list_directory|find|file_search)$/.test(name)) return filePath ? `Looking in ${clip(fileName(filePath), ARG_MAX)}` : "Looking through files";
    if (/^(web_search|websearch|search_web|browser_search|google_search|search)$/.test(name) && !/mail|calendar|drive|gmail|outlook|slack/.test(all)) {
      return query ? `Searching the web for ${quoted(query)}` : "Searching the web";
    }
    if (/^(webfetch|web_fetch|fetch|web_extract|browse|browser_navigate|navigate|open_url|fetch_url)$/.test(name)) return url ? `Opening ${clip(host(url), ARG_MAX)}` : "Opening a web page";
    if (/^browser_/.test(name)) return "Using the browser";
    if (/mail|gmail|outlook|inbox/.test(all)) {
      if (/send|reply|forward/.test(name)) return "Sending an email";
      if (/draft/.test(name)) return "Drafting an email";
      return query ? `Searching mail for ${quoted(query)}` : /search|list|find|query/.test(name) ? "Searching mail" : "Checking mail";
    }
    if (/calendar|event/.test(all)) return "Checking the calendar";
    if (/^(todowrite|todo|todo_write|update_plan|todo_list)$/.test(name)) return "Updating the plan";
    if (/^(task|agent|delegate_task|subagent|spawn_agent)$/.test(name)) return "Handing part of this to a helper";
    if (/^memory/.test(name)) return "Checking memory";
    if (/^session_search$/.test(name)) return "Searching past chats";
    if (/^(skill|skill_view|skills_list|skill_manage)$/.test(name)) {
      const skill = pick(args, ["name", "skill"]);
      return skill ? `Reading the ${clip(skill, ARG_MAX)} skill` : "Reading a skill";
    }
    if (/^(send_message|message)$/.test(name)) return "Sending a message";
    if (/^(vision_analyze|view_image)$/.test(name)) return "Looking at an image";
    if (/image_gen|generate_image|image_generate/.test(name)) return "Making an image";
    if (/^(text_to_speech|tts)$/.test(name)) return "Making audio";
    if (/^(cronjob|cron)$/.test(name)) return "Updating routines";
    if (/^clarify$/.test(name)) return "Asking you a question";
    const pretty = clip((parts.at(-1) || full).replace(/[_-]+/g, " "), 32);
    return `Using ${pretty}`;
  })();
  return finishLine(line);
}

/** Hermes gateway events (`hermes gateway attach --json`). Null when the event is not a step. */
export function hermesActivity(type: string, payload: Record<string, unknown>): string | null {
  if (type === "tool.start") {
    const args = payload.args && Object.keys(asRecord(payload.args) ?? {}).length ? payload.args : (payload.args_text ?? payload.preview ?? payload.context);
    return toolActivity(payload.name, args) || null;
  }
  if (type === "tool.generating") return toolActivity(payload.name) || null;
  if (type === "tool.progress") {
    const message = typeof payload.message === "string" ? payload.message.trim() : "";
    const percent = typeof payload.percent === "number" && Number.isFinite(payload.percent) ? ` (${Math.round(payload.percent)}%)` : "";
    if (message) return finishLine(`${message}${percent}`);
    return null;
  }
  return null;
}

/** One Claude Code `--output-format stream-json` row. */
export function claudeActivity(row: Record<string, unknown>): string | null {
  if (row.type !== "assistant") return null;
  const message = asRecord(row.message);
  const content = message?.content;
  if (!Array.isArray(content)) return null;
  let line: string | null = null;
  for (const block of content) {
    const part = asRecord(block);
    if (part?.type === "tool_use" || part?.type === "server_tool_use") line = toolActivity(part.name, part.input) || line;
  }
  return line;
}

function reasoningHeadline(text: string): string {
  const bold = /\*\*([^*\n]{3,80})\*\*/.exec(text);
  const first = bold ? bold[1] : text.split(/\r?\n/).find((item) => item.trim()) ?? "";
  return squash(first.replace(/^#+\s*/, "").replace(/[*_`]/g, ""));
}

/** One Codex `exec --json` row. */
export function codexActivity(row: Record<string, unknown>): string | null {
  const type = String(row.type ?? "");
  const item = asRecord(row.item);
  if (!item || !/^item\.(started|updated|completed)$/.test(type)) return null;
  const kind = String(item.type ?? item.item_type ?? "");
  const started = type === "item.started";
  if (kind === "command_execution" && started) {
    const command = typeof item.command === "string" ? item.command : "";
    return finishLine(command ? `Running: ${clip(plainCommand(command), ARG_MAX)}` : "Running a command");
  }
  if (kind === "mcp_tool_call" && started) {
    const server = typeof item.server === "string" ? item.server : "";
    const tool = typeof item.tool === "string" ? item.tool : "";
    return toolActivity(server ? `${server}__${tool}` : tool, item.arguments) || null;
  }
  if (kind === "web_search") {
    const query = typeof item.query === "string" ? item.query : "";
    return finishLine(query ? `Searching the web for ${quoted(query)}` : "Searching the web");
  }
  if (kind === "file_change") {
    const changes = Array.isArray(item.changes) ? item.changes : [];
    const first = asRecord(changes[0]);
    const file = typeof first?.path === "string" ? fileName(first.path) : "";
    return finishLine(file ? `Editing ${clip(file, ARG_MAX)}` : "Editing files");
  }
  if (kind === "todo_list" && started) return finishLine("Updating the plan");
  if (kind === "reasoning") {
    const text = typeof item.text === "string" ? item.text : "";
    const headline = reasoningHeadline(text);
    if (headline) return finishLine(headline);
    return started || type === "item.updated" ? finishLine("Reasoning") : null;
  }
  return null;
}

/** One Grok Build JSON row; only tool calls it actually reports count. */
export function grokActivity(row: Record<string, unknown>): string | null {
  const update = String(row.sessionUpdate ?? row.session_update ?? row.type ?? "");
  if (update === "tool_call" || (update === "tool_call_update" && row.status === "in_progress")) {
    const title = typeof row.title === "string" ? row.title.trim() : "";
    const name = row.name ?? row.toolName ?? row.tool_name ?? row.kind;
    const fromTool = name ? toolActivity(name, row.rawInput ?? row.raw_input ?? row.input ?? row.arguments) : "";
    if (fromTool && !/^Using /.test(fromTool)) return fromTool;
    return title ? finishLine(title) : fromTool || null;
  }
  if (update === "tool_use") return toolActivity(row.name, row.input) || null;
  return null;
}

const ROW_MAPPERS: Record<ActivityBrain, (row: Record<string, unknown>) => string | null> = {
  claude: claudeActivity,
  chatgpt: codexActivity,
  grok: grokActivity,
};

/**
 * Feed raw stdout chunks from a CLI; calls `emit` with a new line each time the brain reports a
 * new step. Repeats of the same line are dropped.
 */
export function cliActivityStream(brain: ActivityBrain, emit: (text: string) => void): (chunk: string) => void {
  let pending = "";
  let last = "";
  const mapper = ROW_MAPPERS[brain];
  const take = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) return;
    let row: Record<string, unknown> | null;
    try {
      row = asRecord(JSON.parse(trimmed));
    } catch {
      return;
    }
    if (!row) return;
    let next: string | null;
    try {
      next = mapper(row);
    } catch {
      next = null;
    }
    if (next && next !== last) {
      last = next;
      emit(next);
    }
  };
  return (chunk: string) => {
    pending += chunk;
    if (pending.length > 2_000_000) pending = pending.slice(-200_000);
    const lines = pending.split(/\r?\n/);
    pending = lines.pop() ?? "";
    for (const line of lines) take(line);
  };
}

/** What to show while a bot works: the latest real step, or THINKING. */
export function activityLine(latest: string | null | undefined): string {
  return liveStatusText(latest);
}

/** Cumulative thinking/reasoning text from a CLI stdout chunk. Empty when the brain reported none. */
export function cliThinkingStream(
  brain: ActivityBrain,
  emit: (text: string) => void,
): (chunk: string) => void {
  let pending = "";
  let thinking = "";
  const take = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) return;
    let row: Record<string, unknown> | null;
    try {
      row = asRecord(JSON.parse(trimmed));
    } catch {
      return;
    }
    if (!row) return;
    if (brain === "claude") {
      const event = row.type === "stream_event" && row.event && typeof row.event === "object"
        ? row.event as Record<string, unknown>
        : row;
      if (event.type !== "content_block_delta" || !event.delta || typeof event.delta !== "object") return;
      const delta = event.delta as { type?: unknown; thinking?: unknown; text?: unknown };
      if (delta.type !== "thinking_delta") return;
      const piece = typeof delta.thinking === "string" ? delta.thinking : typeof delta.text === "string" ? delta.text : "";
      if (!piece) return;
      thinking += piece;
      emit(thinking);
      return;
    }
    if (brain !== "chatgpt") return;
    const item = asRecord(row.item);
    if (!item || item.type !== "reasoning") return;
    const text = typeof item.text === "string" ? item.text : typeof item.delta === "string" ? item.delta : typeof row.delta === "string" ? row.delta : "";
    if (!text) return;
    if (row.type === "item.delta") thinking += text;
    else thinking = text;
    emit(thinking);
  };
  return (chunk: string) => {
    pending += chunk;
    if (pending.length > 2_000_000) pending = pending.slice(-200_000);
    const lines = pending.split(/\r?\n/);
    pending = lines.pop() ?? "";
    for (const line of lines) take(line);
  };
}
