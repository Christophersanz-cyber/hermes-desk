import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { pathCandidates, REPLY_IMAGE_EXTENSIONS } from "./reply-files";
import { extensionOf } from "./attachments";

/**
 * Files the owner names in a message ("you made an image and stored it at MEDIA:/home/mybot/.hermes/...").
 * The path may belong to another computer (the backup server's Hermes home) or to a file Hermes has
 * since cleaned out of its scratch folder. This finds the same file on this computer, or says plainly
 * that it is gone, so the bot never has to guess.
 *
 * A file is looked for, in order: at the path itself, at the same place under this computer's Hermes
 * home (/home/<user>/.hermes/x is <hermes home>/x), and in <data dir>/kept-media by file name. The
 * kept-media folder is Elevate OS's own: Hermes never prunes it.
 */
export const KEPT_MEDIA_FOLDER = "kept-media";

export type MentionedFile = { mentioned: string; found: string | null; tried: string[] };

const FOREIGN_HOME = /^(?:\/home\/[^/]+|\/Users\/[^/]+|\/root|[A-Za-z]:[\\/]Users[\\/][^\\/]+(?:[\\/]AppData[\\/]Local)?)[\\/]\.?hermes[\\/](.+)$/i;

/** Where else on this computer the named file could be. Never returns the candidate itself. */
export function alternatePaths(candidate: string, input: { hermesHome: string; dataDir: string }): string[] {
  const out: string[] = [];
  const clean = candidate.replace(/^file:\/\//, "");
  const rest = FOREIGN_HOME.exec(clean)?.[1];
  if (rest && !rest.split(/[\\/]/).includes("..")) out.push(path.join(input.hermesHome, ...rest.split(/[\\/]+/)));
  const name = clean.split(/[\\/]/).pop() || "";
  if (name && !name.startsWith(".") && /^[\w.\- ()]+$/.test(name)) out.push(path.join(input.dataDir, KEPT_MEDIA_FOLDER, name));
  return out.filter((item) => item !== candidate);
}

function isFile(file: string): boolean {
  try {
    return existsSync(file) && statSync(file).isFile() && statSync(file).size > 0;
  } catch {
    return false;
  }
}

/** The files a message names (MEDIA: tags, quoted or bare paths) and where each one is on this computer. */
export function mentionedFiles(text: string, input: { hermesHome: string; dataDir: string }): MentionedFile[] {
  const out: MentionedFile[] = [];
  for (const candidate of pathCandidates(text)) {
    if (!/[\\/]/.test(candidate) || !extensionOf(candidate)) continue;
    const local = path.isAbsolute(candidate) ? [candidate] : [];
    const tried = [...local, ...alternatePaths(candidate, input)];
    out.push({ mentioned: candidate, found: tried.find(isFile) ?? null, tried });
    if (out.length >= 4) break;
  }
  return out;
}

/** A line for the model: what was found, or that the file is gone. Empty when the message names no file. */
export function fileCheckNote(files: readonly MentionedFile[]): string {
  if (!files.length) return "";
  const lines = files.map((file) => {
    if (file.found) {
      const kind = REPLY_IMAGE_EXTENSIONS.has(extensionOf(file.found)) ? "image" : "file";
      return `- ${file.mentioned}: this ${kind} exists on this computer at ${file.found}, and it is attached to your reply automatically. Answer where it is: give that location and say it is attached. Do not invent what it shows.`;
    }
    return `- ${file.mentioned}: this file no longer exists on this computer or on the backup copy (Hermes clears its scratch folder). Tell the owner it is gone, and offer to make a new one. Do not guess what it contained.`;
  });
  return ["File check (done by Elevate OS before this message reached you):", ...lines].join("\n");
}

/** The local paths of the files that were found, for attaching to the reply. */
export function foundPaths(files: readonly MentionedFile[]): string[] {
  return files.flatMap((file) => (file.found ? [file.found] : []));
}
