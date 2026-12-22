"use client";
import Link from "next/link";
import { FormEvent, useState } from "react";
import { InstallHint } from "../install-hint";
import { normalizeUsername } from "../api/invites/protocol";

export default function Join() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  async function join(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const username = normalizeUsername(String(data.get("user")));
    const password = String(data.get("password"));
    if (password !== data.get("again")) return setError("The passwords do not match.");
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/invites/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          // The token sits after '#', so it never appears in server logs.
          token: location.hash.slice(1),
          username,
          password,
          displayName: String(data.get("name")),
        }),
      });
      if (r.ok) setDone(username);
      else setError((await r.json()).error ?? "Could not create the account.");
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (done)
    return (
      <main className="login">
        <form>
          <h2>You&apos;re in</h2>
          <p>{`Your username is ${done}.`}</p>
          <InstallHint />
          <p>Next: sign in, open Settings, then Privacy &amp; devices, and create your recovery key.</p>
          <Link className="primary" href="/">Sign in</Link>
        </form>
      </main>
    );
  return (
    <main className="login">
      <form onSubmit={join}>
        <h2>Join the family chat</h2>
        <input name="name" required maxLength={80} placeholder="Your name" autoComplete="name" />
        <input name="user" required maxLength={64} placeholder="Choose a username" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
        <input name="password" type="password" required minLength={16} placeholder="Password (16 or more)" autoComplete="new-password" />
        <input name="again" type="password" required minLength={16} placeholder="Password again" autoComplete="new-password" />
        <button className="primary" disabled={busy}>
          {busy ? "Creating…" : "Create my account"}
        </button>
        <p role="alert">{error}</p>
      </form>
    </main>
  );
}
