"use client";

import { useEffect, useState } from "react";
import { browserClient, loadConfig, type PublicConfig } from "./browser-auth";

function plainSignInError(message: string): string {
  const text = message.toLowerCase();
  if (text.includes("invalid login") || text.includes("invalid credentials")) return "That email or password is not right.";
  if (text.includes("already")) return "That account already exists. Sign in instead.";
  return "Sign-in did not finish. Try again.";
}

export function SignInForm() {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [ready, setReady] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("error") === "signin") setError("Google sign-in did not finish. Try again.");
    void loadConfig().then((next) => {
      setConfig(next);
      setReady(true);
      if (!next) setError("Not connected.");
    }).catch(() => {
      setReady(true);
      setError("Not connected.");
    });
  }, []);

  async function withClient() {
    if (!config) {
      setError("Not connected.");
      return null;
    }
    return browserClient(config);
  }

  async function signIn(create: boolean) {
    setError("");
    setNotice("");
    if (!email.trim() || !password) {
      setError("Enter an email and a password.");
      return;
    }
    if (password.length < 8) {
      setError("Use at least 8 characters.");
      return;
    }
    const client = await withClient();
    if (!client) return;
    setBusy(true);
    const result = create
      ? await client.auth.signUp({ email: email.trim(), password })
      : await client.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (result.error) {
      setError(plainSignInError(result.error.message));
      return;
    }
    if (create && !result.data.session) {
      setNotice("Check your email to confirm the account.");
      return;
    }
    window.location.assign("/desk");
  }

  async function google() {
    setError("");
    const client = await withClient();
    if (!client) return;
    setBusy(true);
    const result = await client.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
    if (result.error) {
      setBusy(false);
      setError("Google sign-in did not finish. Try again.");
    }
  }

  return (
    <form className="stack" onSubmit={(event) => { event.preventDefault(); void signIn(false); }}>
      <h1>My Bot</h1>
      <p>Sign in to chat. The laptop is optional.</p>
      {!ready ? <p className="note">Checking sign-in.</p> : null}
      <label htmlFor="email">Email</label>
      <input id="email" name="email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} />
      <label htmlFor="password">Password</label>
      <input id="password" name="password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />
      {error ? <p className="error" role="alert">{error}</p> : null}
      {notice ? <p className="ok" role="status">{notice}</p> : null}
      <div className="actions">
        <button className="primary" type="submit" disabled={busy}>Sign in</button>
        <button type="button" disabled={busy} onClick={() => void signIn(true)}>Create account</button>
        <button type="button" disabled={busy || (ready && config?.googleEnabled === false)} onClick={() => void google()}>Continue with Google</button>
      </div>
    </form>
  );
}
