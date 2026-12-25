import { useEffect, useState } from "react";
import { signInProvider } from "../../shared/fallback";
import { CLAUDE_SIGN_IN_OPENING } from "../../shared/subscription-login";

const NAMES = { claude: "Claude", chatgpt: "ChatGPT", grok: "Grok" } as const;

/** Shown when claude auth status or codex login status says the CLI is signed out. */
export function SignInNotice({ text }: { text: string }) {
  const provider = signInProvider(text);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!window.hermesDesk.onSubscriptionLoginStatus) return;
    return window.hermesDesk.onSubscriptionLoginStatus((message) => setStatus(message));
  }, []);

  if (!provider) return null;

  async function startLogin() {
    if (!provider || busy) return;
    setBusy(true);
    setStatus(provider === "claude" ? CLAUDE_SIGN_IN_OPENING : "Opening sign-in…");
    try {
      await window.hermesDesk.subscriptionLogin(provider);
      const auth = await window.hermesDesk.subscriptionStatus?.();
      const state = provider === "chatgpt" ? auth?.chatgpt : provider === "grok" ? auth?.grok : auth?.claude;
      setStatus(state === "signed-in" ? `${NAMES[provider]} signed in` : "Finish sign-in in the browser. Elevate OS will re-check automatically.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : `${NAMES[provider]} sign-in could not start.`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="banner sign-in-banner" role="status">
      <button
        type="button"
        className="text-btn sign-in primary sign-in-banner-btn"
        aria-label={`Sign in to ${NAMES[provider]}`}
        disabled={busy}
        onClick={() => { void startLogin(); }}
      >{status || text}</button>
    </div>
  );
}
