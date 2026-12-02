import { useCallback, useLayoutEffect, useRef, useState, type Ref } from "react";
import { historyReplaced, isNearBottom, planFollow, unseenCount } from "../../shared/chat-scroll";
import { DownIcon } from "../icons";

function scrollToBottom(element: HTMLElement, smooth: boolean) {
  const top = element.scrollHeight;
  if (typeof element.scrollTo !== "function") {
    element.scrollTop = top;
    return;
  }
  element.scrollTo(smooth ? { top, behavior: "smooth" } : { top });
}

/**
 * Keeps a chat pinned to the newest message until the reader scrolls up.
 * New messages that arrive while they are up are counted, and the view is not pulled down.
 */
export function useChatFollow(resetKey: string | null, messages: readonly { id: string }[], followKey: string) {
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  const [away, setAway] = useState(false);
  const [fresh, setFresh] = useState(0);
  const stick = useRef(true);
  const jumping = useRef(false);
  const freshCount = useRef(0);
  const reset = useRef<string | null | undefined>(undefined);
  const seen = useRef(new Set<string>());
  const ref = useCallback((element: HTMLDivElement | null) => {
    setNode(element);
  }, []);

  const applyFresh = useCallback((value: number) => {
    freshCount.current = value;
    setFresh(value);
  }, []);

  useLayoutEffect(() => {
    if (!node) return;
    const onScroll = () => {
      const atBottom = isNearBottom(node.scrollTop, node.scrollHeight, node.clientHeight);
      if (jumping.current) {
        if (!atBottom) return;
        jumping.current = false;
      }
      stick.current = atBottom;
      setAway(!atBottom);
      if (atBottom) applyFresh(0);
    };
    const cancelJump = () => {
      jumping.current = false;
    };
    node.addEventListener("scroll", onScroll, { passive: true });
    node.addEventListener("wheel", cancelJump, { passive: true });
    node.addEventListener("pointerdown", cancelJump);
    node.addEventListener("touchstart", cancelJump, { passive: true });
    return () => {
      node.removeEventListener("scroll", onScroll);
      node.removeEventListener("wheel", cancelJump);
      node.removeEventListener("pointerdown", cancelJump);
      node.removeEventListener("touchstart", cancelJump);
    };
  }, [node, applyFresh]);

  useLayoutEffect(() => {
    if (!node) return;
    const ids = messages.map((message) => message.id);
    const switched = reset.current !== resetKey;
    const replaced = !switched && historyReplaced(seen.current, ids);
    const arrived = switched || replaced ? 0 : unseenCount(seen.current, ids);
    const plan = planFollow({
      switched,
      replaced,
      stick: stick.current,
      arrived,
      fresh: freshCount.current,
    });
    reset.current = resetKey;
    seen.current = new Set(ids);
    stick.current = plan.stick;
    if (plan.scroll) {
      jumping.current = false;
      scrollToBottom(node, false);
    }
    setAway(plan.away);
    applyFresh(plan.fresh);
  }, [node, resetKey, messages, followKey, applyFresh]);

  const pin = useCallback(() => {
    stick.current = true;
    jumping.current = false;
    setAway(false);
    applyFresh(0);
  }, [applyFresh]);

  const jump = useCallback(() => {
    if (!node) return;
    stick.current = true;
    jumping.current = true;
    setAway(false);
    applyFresh(0);
    const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    scrollToBottom(node, !reduce);
  }, [node, applyFresh]);

  return { ref: ref as Ref<HTMLDivElement>, away, fresh, pin, jump };
}

export function JumpToLatest({ visible, fresh, onJump }: { visible: boolean; fresh: number; onJump: () => void }) {
  if (!visible) return null;
  const count = fresh > 99 ? "99+" : String(fresh);
  return (
    <button type="button" className="jump-latest" aria-label="Jump to latest" onClick={onJump}>
      <DownIcon size={22} />
      {fresh > 0 && <span className="jump-badge">{count}</span>}
    </button>
  );
}
