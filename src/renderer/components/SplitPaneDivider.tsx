import { useEffect, useRef, type CSSProperties } from "react";

export function SplitPaneDivider({
  side,
  onResize,
  onReset,
}: {
  side: "left" | "right";
  onResize: (delta: number) => void;
  onReset: () => void;
}) {
  const dragging = useRef(false);
  const lastX = useRef(0);

  useEffect(() => {
    const onMove = (event: MouseEvent) => {
      if (!dragging.current) return;
      const delta = event.clientX - lastX.current;
      lastX.current = event.clientX;
      onResize(side === "left" ? delta : -delta);
    };
    const onUp = () => {
      dragging.current = false;
      document.body.classList.remove("split-dragging");
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [onResize, side]);

  return (
    <input
      type="range"
      className={`split-divider split-divider-${side}`}
      aria-label={side === "left" ? "Resize left sidebar" : "Resize right sidebar"}
      aria-orientation="vertical"
      min={0}
      max={1000}
      defaultValue={500}
      style={{ "--divider-side": side } as CSSProperties}
      onMouseDown={(event) => {
        dragging.current = true;
        lastX.current = event.clientX;
        document.body.classList.add("split-dragging");
        event.preventDefault();
      }}
      onDoubleClick={() => onReset()}
    />
  );
}