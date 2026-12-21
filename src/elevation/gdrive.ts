const DRIVE = "https://www.googleapis.com/drive/v3";

export async function gdriveSearchFiles(token: string, query = ""): Promise<{ id: string; name: string }[]> {
  const q = query.trim() ? `name contains '${query.replace(/'/g, "")}'` : "trashed = false";
  const url = `${DRIVE}/files?pageSize=20&fields=files(id,name)&q=${encodeURIComponent(q)}`;
  const response = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
  if (!response.ok) throw new Error(`Google Drive returned ${response.status}.`);
  const body = (await response.json()) as { files?: { id?: string; name?: string }[] };
  return (body.files ?? []).flatMap((file) => (file.id && file.name ? [{ id: file.id, name: file.name }] : []));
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