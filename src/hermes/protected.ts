export function isProtectedProfile(slug: string): boolean {
  return slug.trim().toLowerCase() === "mail";
}

export class ProtectedProfileError extends Error {
  constructor(message = "The mail profile is read-only. Hermes Desk will not change it, its skills, or its jobs.") {
    super(message);
    this.name = "ProtectedProfileError";
  }
}

export function assertWritableProfile(slug: string): void {
  if (isProtectedProfile(slug)) throw new ProtectedProfileError();
}
