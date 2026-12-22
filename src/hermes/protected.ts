export const MAIL_PROFILE_SLUG = "mail";

export function isProtectedProfile(slug: string): boolean {
  return slug.trim().toLowerCase() === MAIL_PROFILE_SLUG;
}

export class ProtectedProfileError extends Error {
  constructor(message = "The mail profile is read-only for jobs, persona, and model. Elevate OS will not change those, or disable, rename, or remove its skills.") {
    super(message);
    this.name = "ProtectedProfileError";
  }
}

export function assertWritableProfile(slug: string): void {
  if (isProtectedProfile(slug)) throw new ProtectedProfileError();
}
