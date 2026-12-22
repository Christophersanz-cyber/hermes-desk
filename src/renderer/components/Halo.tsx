import type { CSSProperties, ReactNode } from "react";
import { haloSizeClass, type HaloState } from "../../shared/halo-state";

/**
 * The Elevate OS halo: a twin ring with a light sweep (halo.css). [color] is the bot's colour,
 * [state] picks the motion. Children (an avatar letter or picture) sit in the hollow centre.
 */
export function Halo({
  size,
  color,
  state = "idle",
  className = "",
  children,
}: {
  size: number;
  color: string;
  state?: HaloState;
  className?: string;
  children?: ReactNode;
}) {
  const sizeClass = haloSizeClass(size);
  const style = { "--size": `${size}px`, "--hc": color } as CSSProperties;
  const small = sizeClass === "halo--sm";
  return (
    <span className={["halo", sizeClass, className].filter(Boolean).join(" ")} style={style} data-state={state} aria-hidden="true">
      {!small && <span className="bloom" />}
      <span className="glass" />
      <span className="ring-o" />
      {!sizeClass && <span className="ring-i" />}
      <span className="sweep-wrap"><span className="sweep" /></span>
      {!small && (
        <>
          <span className="ripple r1"><span className="ripple-ring" /></span>
          <span className="ripple r2"><span className="ripple-ring" /></span>
          <span className="ripple r3"><span className="ripple-ring" /></span>
        </>
      )}
      {children && <span className="halo-core">{children}</span>}
    </span>
  );
}
