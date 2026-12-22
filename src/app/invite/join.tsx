"use client";
import { FormEvent, useState } from "react";
import Inbox from "../inbox";
import { InstallHint } from "../install-hint";
import { isAppleMobile, isInstalled } from "../installed";
import { normalizeUsername, suggestUsername } from "../api/invites/protocol";

export default function Join() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<string>();
  const [visible, setVisible] = useState(false);
  const [joined, setJoined] = useState<{ user: string; password: string }>();
  const [appFirst, setAppFirst] = useState(false);
  const username = picked ?? suggestUsername(name);

  async function join(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const user = normalizeUsername(username);
    const password = String(new FormData(e.currentTarget).get("password"));
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/invites/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          // The token sits after '#', so it never appears in server logs.
          token: location.hash.slice(1),
          username: user,
          password,
          displayName: name,
        }),
      });
      if (!r.ok) return setError((await r.json()).error ?? "Could not create the account.");
      // An iPhone's Home Screen app can't see what Safari has stored, so signing
      // in here would set up a device they then leave behind.
      setAppFirst(isAppleMobile() && !isInstalled());
      // The link is used up. A refresh should open COVE, not this form.
      history.replaceState(null, "", "/");
      setJoined({ user, password });
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (joined && appFirst)
    return (
      <main className="login">
        <form onSubmit={(e) => e.preventDefault()}>
          <h2>You&apos;re in, {name.trim().split(/\s+/)[0]}</h2>
          <p>
            Your username is <b>{joined.user}</b>. You&apos;ll need it and your password once, in the app.
          </p>
          <InstallHint />
          <button type="button" className="option" onClick={() => setAppFirst(false)}>
            Carry on in Safari instead
          </button>
        </form>
      </main>
    );
  if (joined) return <Inbox live joined={joined} />;
  return (
    <main className="login">
      <form onSubmit={join}>
        <h2>Join the family chat</h2>
        <input
          name="name"
          required
          maxLength={80}
          placeholder="Your name"
          autoComplete="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <label htmlFor="join-user">Your username</label>
        <input
          id="join-user"
          name="user"
          required
          maxLength={64}
          placeholder="Filled in from your name"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={username}
          onChange={(e) => setPicked(e.target.value)}
        />
        <input
          name="password"
          type={visible ? "text" : "password"}
          required
          minLength={16}
          placeholder="Make up a password"
          autoComplete="new-password"
          autoCapitalize="none"
        />
        <p>
          At least 16 characters. Let your phone suggest one, or use four random words.{" "}
          <button type="button" onClick={() => setVisible(!visible)}>
            <b>{visible ? "Hide password" : "Show password"}</b>
          </button>
        </p>
        <button className="primary" disabled={busy}>
          {busy ? "Joining…" : "Join"}
        </button>
        <p role="alert">{error}</p>
      </form>
    </main>
  );
}
