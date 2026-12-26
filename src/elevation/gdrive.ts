const DRIVE = "https://www.googleapis.com/drive/v3";
export const GDRIVE_VERIFY_TIMEOUT_MS = 6000;

export type GdriveLiveCheck =
  | { ok: true; email: string; displayName: string }
  | { ok: false; reason: string };

/** Live Google Drive about check. oauth is verified only for @elevationhfc.com. */
export async function verifyElevationGdriveToken(
  token: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = GDRIVE_VERIFY_TIMEOUT_MS,
): Promise<GdriveLiveCheck> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(`${DRIVE}/about?fields=user(emailAddress,displayName)`, {
      headers: { authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    if (response.status === 401 || response.status === 403) {
      return { ok: false, reason: "Not connected — sign in again" };
    }
    if (!response.ok) return { ok: false, reason: "Not connected — couldn't verify" };
    const body = await response.json() as { user?: { emailAddress?: unknown; displayName?: unknown } };
    const email = typeof body.user?.emailAddress === "string" ? body.user.emailAddress.trim() : "";
    const displayName = typeof body.user?.displayName === "string" ? body.user.displayName.trim() : "";
    if (!email.toLowerCase().endsWith("@elevationhfc.com")) {
      return { ok: false, reason: "Not connected — sign in with an @elevationhfc.com account" };
    }
    return { ok: true, email, displayName };
  } catch {
    return { ok: false, reason: "Not connected — couldn't verify" };
  } finally {
    clearTimeout(timer);
  }
}

export async function gdriveSearchFiles(token: string, query = ""): Promise<{ id: string; name: string; mimeType?: string }[]> {
  const q = query.trim()
    ? `trashed = false and name contains '${query.replace(/'/g, "")}'`
    : "trashed = false";
  const url = `${DRIVE}/files?pageSize=50&orderBy=modifiedTime desc&fields=files(id,name,mimeType)&q=${encodeURIComponent(q)}`;
  const response = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
  if (!response.ok) throw new Error(`Google Drive returned ${response.status}.`);
  const body = (await response.json()) as { files?: { id?: string; name?: string; mimeType?: string }[] };
  return (body.files ?? []).flatMap((file) => (
    file.id && file.name
      ? [{ id: file.id, name: file.name, mimeType: file.mimeType }]
      : []
  ));
}

export async function gdriveDownloadFile(token: string, id: string): Promise<{ name: string; bytes: Buffer; mimeType: string }> {
  const meta = await fetch(`${DRIVE}/files/${encodeURIComponent(id)}?fields=name,mimeType`, { headers: { authorization: `Bearer ${token}` } });
  if (!meta.ok) throw new Error(`Google Drive metadata returned ${meta.status}.`);
  const info = (await meta.json()) as { name?: string; mimeType?: string };
  const media = await fetch(`${DRIVE}/files/${encodeURIComponent(id)}?alt=media`, { headers: { authorization: `Bearer ${token}` } });
  if (!media.ok) throw new Error(`Google Drive download returned ${media.status}.`);
  const bytes = Buffer.from(await media.arrayBuffer());
  return {
    name: String(info.name ?? "drive-file.bin").slice(0, 180),
    mimeType: String(info.mimeType ?? "application/octet-stream"),
    bytes,
  };
}