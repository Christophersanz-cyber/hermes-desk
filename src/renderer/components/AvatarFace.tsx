import { useEffect, useState, type ReactNode } from "react";
import { AVATAR_COLORS } from "../../shared/profile";
import { PERSONA_READ_MS, withTimeout } from "../../shared/deadline";

export function AvatarFace({
  value,
  name,
  large = false,
  small = false,
  children,
}: {
  value: string;
  name: string;
  large?: boolean;
  small?: boolean;
  children?: ReactNode;
}) {
  const letter = (name || "?").trim().slice(0, 1).toUpperCase() || "?";
  const haloMark = value === "halo";
  const stored = value.startsWith("avatars/");
  const [loaded, setLoaded] = useState("");
  const [failed, setFailed] = useState("");
  useEffect(() => {
    if (!stored) return undefined;
    let cancel = false;
    setLoaded("");
    setFailed("");
    void withTimeout(window.hermesDesk.readAvatar(value), PERSONA_READ_MS, "That picture could not be read.").then(
      (url) => { if (!cancel) setLoaded(url); },
      (error: unknown) => { if (!cancel) setFailed(error instanceof Error ? error.message : "That picture could not be read."); },
    );
    return () => { cancel = true; };
  }, [stored, value]);
  const shown = stored ? loaded : value;
  const photo = shown.startsWith("data:image/");
  const color = /^#[0-9a-f]{6}$/i.test(shown);
  const className = `avatar${large ? " lg" : ""}${small ? " sm" : ""}${photo ? " photo" : ""}${haloMark ? " halo-mark" : ""}`;
  return (
    <span className={className} style={color ? { background: shown } : undefined} aria-hidden="true" title={failed || undefined}>
      {haloMark ? null : photo ? <img src={shown} alt="" /> : color || !shown ? letter : shown}
      {children}
    </span>
  );
}

export async function resizedAvatar(file: File): Promise<{ mime: "image/png" | "image/webp"; base64: string }> {
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("That image could not be read."));
      element.src = url;
    });
    const size = 256;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("That image could not be read.");
    context.beginPath();
    context.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    context.clip();
    const side = Math.min(image.width, image.height);
    context.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, size, size);
    const webp = canvas.toDataURL("image/webp", 0.86);
    const chosen = webp.startsWith("data:image/webp;base64,") ? webp : canvas.toDataURL("image/png");
    const mime = chosen.startsWith("data:image/webp") ? "image/webp" : "image/png";
    const base64 = chosen.split(",")[1] ?? "";
    if (!base64) throw new Error("That image could not be read.");
    return { mime, base64 };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function avatarForEditor(value: string): string {
  if (value.startsWith("data:image/") && value.length > 80_000) return "";
  return value;
}

export function ColorChoices({ value, onPick }: { value: string; onPick: (color: string) => void }) {
  return (
    <div className="avatar-pick" role="listbox" aria-label="Avatar color">
      {AVATAR_COLORS.map((color) => (
        <button key={color} type="button" className={value === color ? "on" : ""} style={{ background: color, width: 28, height: 28, padding: 0 }} aria-label={color} onClick={() => onPick(color)} />
      ))}
    </div>
  );
}

export async function cropCircle(file: File): Promise<string> {
  const picture = await resizedAvatar(file);
  return `data:${picture.mime};base64,${picture.base64}`;
}
