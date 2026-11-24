import type { ReactNode } from "react";
import { AVATAR_COLORS } from "../../shared/profile";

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
  const photo = value.startsWith("data:image/");
  const color = /^#[0-9a-f]{6}$/i.test(value);
  const className = `avatar${large ? " lg" : ""}${small ? " sm" : ""}${photo ? " photo" : ""}`;
  return (
    <span className={className} style={color ? { background: value } : undefined} aria-hidden="true">
      {photo ? <img src={value} alt="" /> : color || !value ? letter : value}
      {children}
    </span>
  );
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
    return canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}
