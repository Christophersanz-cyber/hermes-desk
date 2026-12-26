import { useEffect, useState } from "react";

const SHOW_AFTER = 280;

function isScrollable(node: Element): node is HTMLElement {
  if (!(node instanceof HTMLElement)) return false;
  const style = window.getComputedStyle(node);
  const overflow = `${style.overflowY} ${style.overflow}`;
  return /(auto|scroll)/.test(overflow) && node.scrollHeight > node.clientHeight + 8;
}

function activeScroller(from: EventTarget | null): HTMLElement | null {
  let node = from instanceof Element ? from : null;
  while (node) {
    if (isScrollable(node) && node.scrollTop > 0) return node;
    node = node.parentElement;
  }
  const candidates = [...document.querySelectorAll<HTMLElement>(".elevation-body, .messages, .page-canvas, .elevation-deal-body, .settings-modal")];
  return candidates.find((item) => item.scrollTop > SHOW_AFTER) ?? null;
}

export function BackToTop() {
  const [visible, setVisible] = useState(false);
  const [target, setTarget] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const onScroll = (event: Event) => {
      const node = activeScroller(event.target);
      setTarget(node);
      setVisible(Boolean(node && node.scrollTop > SHOW_AFTER));
    };
    document.addEventListener("scroll", onScroll, true);
    return () => document.removeEventListener("scroll", onScroll, true);
  }, []);

  if (!visible || !target) return null;
  return (
    <button
      type="button"
      className="back-to-top"
      aria-label="Back to top"
      title="Back to top"
      onClick={() => {
        const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (typeof target.scrollTo === "function") target.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
        else target.scrollTop = 0;
        setVisible(false);
      }}
    >
      Top
    </button>
  );
}
