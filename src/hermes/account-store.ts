import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { atomicWrite } from "./atomic";
import { avatarAllowed, avatarRejection, cleanDisplayName, type AccountProfile } from "../shared/profile";

type StoredProfile = {
  schema: 1;
  displayName: string;
  avatar: string;
};

export class AccountStore {
  constructor(private readonly dataDir: string) {}

  read(): StoredProfile {
    const file = this.file();
    if (!existsSync(file)) return { schema: 1, displayName: "", avatar: "" };
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8")) as Partial<StoredProfile>;
      const displayName = typeof parsed.displayName === "string" ? cleanDisplayName(parsed.displayName) ?? "" : "";
      const avatar = typeof parsed.avatar === "string" && avatarAllowed(parsed.avatar) ? parsed.avatar : "";
      return { schema: 1, displayName, avatar };
    } catch {
      return { schema: 1, displayName: "", avatar: "" };
    }
  }

  publicProfile(fallbackName: string): AccountProfile {
    const stored = this.read();
    return {
      schema: 1,
      displayName: stored.displayName || fallbackName || "Account",
      avatar: stored.avatar,
    };
  }

  save(input: { displayName?: string; avatar?: string }, fallbackName: string): AccountProfile {
    const current = this.read();
    const displayName = input.displayName === undefined ? current.displayName : cleanDisplayName(input.displayName);
    if (!displayName) throw new Error("Use a short display name.");
    const avatar = input.avatar === undefined ? current.avatar : input.avatar;
    if (avatar && !avatarAllowed(avatar)) throw new Error(avatarRejection(avatar) ?? "That avatar cannot be saved.");
    const next: StoredProfile = { schema: 1, displayName, avatar: avatar || "" };
    atomicWrite(this.file(), `${JSON.stringify(next, null, 2)}\n`);
    return this.publicProfile(fallbackName);
  }

  private file(): string {
    return path.join(this.dataDir, "profile.json");
  }
}
