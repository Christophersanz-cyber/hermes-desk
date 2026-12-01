import { signInProvider } from "../../shared/fallback";

const NAMES = { claude: "Claude", chatgpt: "ChatGPT", grok: "Grok" } as const;

/** Shown when claude auth status or codex login status says the CLI is signed out. */
export function SignInNotice({ text }: { text: string }) {
  const provider = signInProvider(text);
  if (!provider) return null;
  return (
    <div className="banner" role="status">
      <p>{text}</p>
      <button
        type="button"
        className="text-btn sign-in primary"
        aria-label={`Sign in to ${NAMES[provider]}`}
        onClick={() => { void window.hermesDesk.subscriptionLogin(provider); }}
      >Sign in</button>
    </div>
  );
}
