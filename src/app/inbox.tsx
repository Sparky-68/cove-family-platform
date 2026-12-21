"use client";
import { useState, useRef, useEffect, Fragment, FormEvent } from "react";
import {
  Search,
  SquarePen,
  Settings,
  Info,
  LockKeyhole,
  CheckCheck,
  Smile,
  SendHorizontal,
  Plus,
  ArrowLeft,
  X,
  Users,
  ChevronRight,
  Check,
  ShieldCheck,
  Image as Picture,
  LogOut,
  Heart,
  MessageCircle,
} from "lucide-react";
import { Devices } from "./devices";
import { CryptoEvent, VerificationPhase, VerificationRequestEvent, type VerificationRequest } from "matrix-js-sdk/lib/crypto-api";
import { sample, portraits } from "./sample";
import { Chat, Message, login, send, time, create } from "./messenger";
import { inspectEncryptionRecoveryStatus } from "./recovery-status";
function Brand() {
  return (
    <div className="brand">
      <svg width="42" height="42" viewBox="0 0 44 44" fill="none">
        <circle cx="22" cy="22" r="21" fill="#2478ef" />
        <path d="M3 23C15 4 25 31 41 14C30 39 16 13 3 23Z" fill="white" />
        <path d="M6 29C16 19 24 36 37 25C26 41 17 26 6 29Z" fill="#a3e4ff" />
      </svg>
      COVE
    </div>
  );
}
function Avatar({
  name,
  pic,
  online = false,
}: {
  name: string;
  pic?: string;
  online?: boolean;
}) {
  const src = pic || portraits[name.split(" ")[0]];
  return (
    <span className="avatar">
      {src ? (
        <img alt="" src={`/${src}.jpg`} />
      ) : name === "Siblings" ? (
        <Users size={24} />
      ) : (
        name.replace(/^@/, "")[0]?.toUpperCase()
      )}
      {online && <i />}
    </span>
  );
}

function EncryptionRecoveryStatus({
  client,
  userId,
  deviceId,
}: {
  client: NonNullable<Awaited<ReturnType<typeof login>>>["client"];
  userId: string;
  deviceId: string;
}) {
  const [result, setResult] = useState<Awaited<ReturnType<typeof inspectEncryptionRecoveryStatus>>>();
  const [checking, setChecking] = useState(false);
  const [failed, setFailed] = useState(false);

  async function check() {
    setResult(undefined);
    setFailed(false);
    const crypto = client.getCrypto();
    if (!crypto) {
      setFailed(true);
      return;
    }
    setChecking(true);
    try {
      setResult(await inspectEncryptionRecoveryStatus(crypto, userId, deviceId));
    } catch {
      setFailed(true);
    } finally {
      setChecking(false);
    }
  }

  return (
    <section aria-label="Encryption recovery status">
      <p>
        This check only reads Matrix SDK status. It cannot prove this browser still
        has its original crypto store or that every past message can be restored.
      </p>
      <p>
        Room-key backup: Not safely inspectable. Matrix SDK initialisation performs
        automatic backup reconciliation during login, so this check does not query
        backup status.
      </p>
      <button className="option" onClick={check} disabled={checking}>
        {checking ? "Checking…" : "Check recovery status"}
      </button>
      {failed && <p role="status">Status could not be checked. No recovery changes were made.</p>}
      {result && (
        <div role="status">
          <p>Device verification: {result.deviceVerified === null ? "Unknown" : result.deviceVerified ? "Verified" : "Not verified"}</p>
          <p>Cross-signing public keys: {result.crossSigning.publicKeysAvailable ? "Available" : "Unavailable"}</p>
          <p>Cross-signing private keys in Secret Storage: {result.crossSigning.privateKeysInSecretStorage ? "Present" : "Not confirmed"}</p>
          <p>Secret Storage status: {result.secretStorageReady ? "Ready" : "Incomplete"}</p>
        </div>
      )}
      <p>For missing or untrusted keys, stop and use a verified recovery process. COVE does not currently provide one.</p>
    </section>
  );
}
const emojis = [
  "😀",
  "😂",
  "🥰",
  "😍",
  "🥹",
  "😊",
  "😎",
  "😅",
  "🤗",
  "🤔",
  "😭",
  "😮",
  "❤️",
  "💙",
  "👍",
  "🙌",
  "👏",
  "🙏",
  "🫶",
  "🎉",
  "☀️",
  "🌊",
  "🏖️",
  "✨",
];
export default function Inbox({ live }: { live: boolean }) {
  const [session, setSession] = useState<Awaited<ReturnType<typeof login>>>(),
    [status, setStatus] = useState("Connecting"),
    [chats, setChats] = useState<Chat[]>(live ? [] : sample),
    [id, select] = useState(live ? "" : "family"),
    [mobile, open] = useState(false),
    [filter, tab] = useState("All"),
    [q, query] = useState(""),
    [panel, show] = useState(""),
    [find, search] = useState(""),
    [drafts, write] = useState<Record<string, string>>({}),
    [emoji, pick] = useState(false),
    [busy, wait] = useState(false),
    [error, notify] = useState(""),
    [image, zoom] = useState(""),
    [people, choose] = useState<string[]>([]),
    [large, enlarge] = useState(false),
    [reaction, react] = useState("");
  const [incomingVerificationCount, setIncomingVerificationCount] = useState(0);
  const scroll = useRef<HTMLDivElement>(null),
    file = useRef<HTMLInputElement>(null),
    input = useRef<HTMLInputElement>(null);
  const chat = chats.find((c) => c.id === id) ?? (!id ? chats[0] : undefined),
    key = chat?.id || "",
    draft = drafts[key] || "";
  const setDraft = (v: string) => write((d) => ({ ...d, [key]: v }));
  const visible = chats.filter(
    (c) =>
      (filter === "All" || (filter === "Unread" ? c.unread : c.group)) &&
      (c.name + " " + c.people.join(" "))
        .toLowerCase()
        .includes(q.toLowerCase()),
  );
  const close = () => {
    show("");
    zoom("");
    pick(false);
    react("");
    notify("");
  };
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [key, chat?.messages.length, mobile, large]);
  useEffect(() => {
    const client = session?.client;
    const crypto = client?.getCrypto();
    if (!client || !crypto) return;

    const updateCount = () => {
      const users = new Set(
        client.getRooms()
          .filter((room) => room.getMyMembership() === "join")
          .flatMap((room) => room.getJoinedMembers().map((member) => member.userId)),
      );
      const pending = new Set<VerificationRequest>();
      for (const userId of users) {
        for (const request of crypto.getVerificationRequestsToDeviceInProgress(userId)) {
          if (!request.initiatedByMe && request.phase === VerificationPhase.Requested) pending.add(request);
        }
      }
      setIncomingVerificationCount(pending.size);
    };
    const trackedRequests = new Set<VerificationRequest>();
    const onRequest = (request: VerificationRequest) => {
      if (!request.initiatedByMe && !trackedRequests.has(request)) {
        trackedRequests.add(request);
        request.on(VerificationRequestEvent.Change, updateCount);
      }
      updateCount();
    };
    client.on(CryptoEvent.VerificationRequestReceived, onRequest);
    queueMicrotask(updateCount);
    return () => {
      client.off(CryptoEvent.VerificationRequestReceived, onRequest);
      for (const request of trackedRequests) request.off(VerificationRequestEvent.Change, updateCount);
    };
  }, [session]);
  function enter(c: Chat) {
    select(c.id);
    open(true);
    search("");
    close();
    if (!live)
      setChats((cs) => cs.map((x) => (x === c ? { ...x, unread: 0 } : x)));
    else {
      const r = session?.client.getRoom(c.id);
      const e = r?.getLiveTimeline().getEvents().at(-1);
      if (e)
        session?.client
          .sendReadReceipt(e)
          .catch(() => notify("Read receipt unavailable."));
    }
  }
  async function signin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const data = new FormData(e.currentTarget);
    wait(true);
    notify("");
    try {
      setSession(
        await login(
          String(data.get("user")),
          String(data.get("password")),
          setChats,
          setStatus,
        ),
      );
    } catch (err) {
      notify(
        err instanceof Error && err.message.length < 60
          ? err.message
          : "Encrypted session unavailable.",
      );
    } finally {
      wait(false);
    }
  }
  async function logout() {
    // Stop the Matrix client before attempting server-side logout. Keep the
    // account lock until the logout request has completed so another tab
    // cannot initialise the same IndexedDB crypto store during teardown.
    session?.client.stopClient();
    let revoked = false;
    try {
      const r = await fetch("/api/session", {
        method: "DELETE",
        headers: { "X-Cove-Device": session?.device || "" },
      });
      if (!r.ok) throw new Error("Logout request failed");
      const result: { revoked?: boolean } = await r.json();
      revoked = result.revoked === true;
    } catch {
      // The session may remain valid on Synapse. The API clears this browser's
      // cookie; a later login with the same device ID will replace its token.
    } finally {
      // Release only after the server request has resolved, including errors.
      session?.release();
    }
    if (!revoked) {
      alert(
        "Server logout could not be confirmed. The Matrix session may remain valid; remove this device from another verified client.",
      );
    }
    location.reload();
  }
  function mutate(fn: (messages: Message[]) => Message[]) {
    setChats((cs) =>
      cs.map((c) => (c.id === key ? { ...c, messages: fn(c.messages) } : c)),
    );
  }
  async function submit(pic?: string) {
    if (!chat || busy || (!draft.trim() && !pic)) return;
    wait(true);
    notify("");
    pick(false);
    try {
      if (session) await send(session.client, key, draft.trim());
      else
        mutate((ms) => [
          ...ms,
          {
            id: crypto.randomUUID(),
            from: "You",
            text: draft.trim(),
            time: time(),
            pic,
          },
        ]);
      setDraft("");
      search("");
    } catch {
      notify(
        "Message not confirmed. Check your encrypted session before retrying.",
      );
    } finally {
      wait(false);
    }
  }
  async function start(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget),
      name = String(data.get("name")).trim();
    wait(true);
    try {
      if (session) {
        const users = String(data.get("users"))
          .split(",")
          .map((x) => x.trim());
        select(await create(session.client, name, users));
        open(true);
        close();
      } else {
        if (!people.length) return;
        const existing =
          people.length === 1 && chats.find((c) => c.name === people[0]);
        if (existing) enter(existing);
        else {
          const c = {
            id: crypto.randomUUID(),
            name: name || people.join(", "),
            people: [...people, "Alex"],
            group: people.length > 1,
            unread: 0,
            messages: [],
          };
          setChats((cs) => [c, ...cs]);
          select(c.id);
          open(true);
          close();
        }
      }
      query("");
      tab("All");
      search("");
    } catch {
      notify("Unable to create chat. Check family usernames.");
    } finally {
      wait(false);
    }
  }
  if (live && !session)
    return (
      <main className="login">
        <form onSubmit={signin}>
          <Brand />
          <h2>Family sign in</h2>
          <p>Use the account created by your family administrator.</p>
          <input
            name="user"
            autoComplete="username"
            required
            placeholder="cove-test1"
          />
          <input
            type="password"
            name="password"
            required
            autoComplete="current-password"
            placeholder="Password"
          />
          <p>
            This browser uses a persistent Matrix device ID. Keep this browser&apos;s site
            storage intact. If storage is cleared or the device is revoked, stop
            and use the recovery process; do not register a replacement device.
          </p>
          <button className="primary" disabled={busy}>
            {busy ? "Connecting…" : "Sign in"}
          </button>
          <p>{error}</p>
        </form>
      </main>
    );
  return (
    <main className={`${mobile ? "opened" : ""} ${large ? "large" : ""}`}>
      <aside>
        <div className="sideTop">
          <Brand />
          <div className="heading">
            <h1>Messages</h1>
            <button
              className="new"
              aria-label="New message"
              onClick={() => {
                choose([]);
                show("New message");
              }}
            >
              <SquarePen size={20} />
            </button>
          </div>
          <label className="field">
            <Search size={19} />
            <input
              placeholder="Search conversations"
              value={q}
              onChange={(e) => query(e.target.value)}
            />
            {q && (
              <button onClick={() => query("")}>
                <X size={16} />
              </button>
            )}
          </label>
          <nav>
            {["All", "Unread", "Groups"].map((t) => (
              <button
                key={t}
                className={filter === t ? "active" : ""}
                onClick={() => tab(t)}
              >
                {t}
              </button>
            ))}
          </nav>
        </div>
        <div className="list">
          {visible.map((c) => {
            const last = c.messages.at(-1);
            return (
              <button
                key={c.id}
                onClick={() => enter(c)}
                className={
                  "row " +
                  (key === c.id ? "selected " : "") +
                  (c.unread ? "unread" : "")
                }
              >
                <Avatar
                  name={c.name}
                  pic={c.avatar}
                  online={!live && ["Mom", "Jake", "Sophie"].includes(c.name)}
                />
                <span className="meta">
                  <span>
                    <strong>{c.name}</strong>
                    <small>{last?.time}</small>
                  </span>
                  <span>
                    <span className="snippet">
                      {last?.from === "You" &&
                        (live ? (
                          <Check size={16} aria-label="Sent" />
                        ) : (
                          <CheckCheck size={16} />
                        ))}
                      {last?.pic && <Picture size={15} />}
                      {c.invite
                        ? "Invitation"
                        : last?.text ||
                          (last?.pic ? "Photo" : "No messages yet")}
                    </span>
                    {!!c.unread && <b>{c.unread}</b>}
                  </span>
                </span>
              </button>
            );
          })}
          {!visible.length && (
            <p className="empty">
              {filter === "Unread"
                ? "All caught up"
                : !chats.length
                  ? "Start a family conversation"
                  : "No conversations found"}
            </p>
          )}
        </div>
        <button className="profile" onClick={() => show("Settings")}>
          <Avatar name={session?.user || "Alex"} online={!live} />
          <span>
            <strong>{session?.user || "Alex Morgan"}</strong>
            <small>{live ? status : "Local preview"}</small>
          </span>
          <Settings size={21} />
        </button>
      </aside>
      <section
        className="conversation"
        onClick={() => {
          pick(false);
          react("");
        }}
      >
        {chat ? (
          <>
            <header>
              <button
                className="back"
                onClick={() => open(false)}
                aria-label="Back"
              >
                <ArrowLeft />
              </button>
              <button
                className="identity"
                onClick={() => show("Conversation info")}
              >
                <Avatar name={chat.name} pic={chat.avatar} />
                <span>
                  <strong>{chat.name}</strong>
                  <small>
                    {chat.group
                      ? `${chat.people.length} members`
                      : chat.invite
                        ? "Invitation"
                        : live
                          ? "Private chat"
                          : ["Mom", "Jake", "Sophie"].includes(chat.name)
                            ? "Online"
                            : "Offline"}
                  </small>
                </span>
              </button>
              <button
                className="security"
                onClick={() => show("Privacy")}
                aria-label={live ? "Encrypted conversation" : "Private preview"}
              >
                <LockKeyhole size={14} aria-hidden="true" />
                <span>{live ? "Encrypted" : "Private preview"}</span>
              </button>
              {live && session && (
                <button
                  className="verify-devices-control"
                  onClick={() => show("Verify devices")}
                  aria-label={`Verify devices${incomingVerificationCount ? `, ${incomingVerificationCount} incoming requests` : ""}`}
                >
                  <ShieldCheck aria-hidden="true" />
                  <span>Verify devices</span>
                  {incomingVerificationCount > 0 && (
                    <span className="verification-badge" aria-label={`${incomingVerificationCount} incoming verification requests`}>
                      {incomingVerificationCount}
                    </span>
                  )}
                </button>
              )}
              <button
                aria-label="Search messages"
                onClick={() => {
                  show(panel === "search" ? "" : "search");
                  search("");
                }}
              >
                <Search />
              </button>
              <button
                aria-label="Conversation info"
                onClick={() => show("Conversation info")}
              >
                <Info />
              </button>
            </header>
            {panel === "search" && (
              <div className="field search">
                <Search size={17} />
                <input
                  autoFocus
                  value={find}
                  onChange={(e) => search(e.target.value)}
                  placeholder="Find a message"
                />
                <button
                  onClick={() => {
                    search("");
                    close();
                  }}
                >
                  <X />
                </button>
              </div>
            )}
            <div ref={scroll} className="timeline">
              <div className="thread">
                {chat.messages
                  .filter(
                    (m) =>
                      panel !== "search" ||
                      m.text.toLowerCase().includes(find.toLowerCase()),
                  )
                  .map((m, i, ms) => {
                    const mine = m.from === "You";
                    return (
                      <Fragment key={m.id}>
                        {(!i || m.day !== ms[i - 1]?.day) && (
                          <div className="day">{m.day || "Today"}</div>
                        )}
                        <div
                          className={
                            "message " +
                            (mine ? "mine " : "") +
                            (m.heart ? "reacted" : "")
                          }
                        >
                          {!mine && <Avatar name={m.from} />}
                          <article
                            onDoubleClick={() =>
                              !live &&
                              mutate((ms) =>
                                ms.map((x) =>
                                  x === m ? { ...x, heart: !x.heart } : x,
                                ),
                              )
                            }
                          >
                            {!mine && chat.group && (
                              <strong
                                className={
                                  "sender " +
                                  (m.from === "Emma"
                                    ? "pink"
                                    : m.from === "Dad"
                                      ? "green"
                                      : "")
                                }
                              >
                                {m.from}
                              </strong>
                            )}
                            {m.pic && (
                              <button
                                className="photo"
                                onClick={() => zoom(m.pic!)}
                              >
                                <img src={m.pic} alt="Shared photo" />
                              </button>
                            )}
                            <div className="text">
                              {m.text}
                              <time>
                                {m.time}
                                {mine &&
                                  (live ? (
                                    <Check size={16} aria-label="Sent" />
                                  ) : (
                                    <CheckCheck size={16} />
                                  ))}
                              </time>
                            </div>
                            {m.heart && (
                              <button
                                className="heart"
                                onClick={() =>
                                  mutate((ms) =>
                                    ms.map((x) =>
                                      x === m ? { ...x, heart: false } : x,
                                    ),
                                  )
                                }
                              >
                                ❤️
                              </button>
                            )}
                            {!live && (
                              <button
                                aria-label="React"
                                className="react"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  react(m.id);
                                }}
                              >
                                <Smile size={17} />
                              </button>
                            )}
                            {reaction === m.id && (
                              <button
                                className="heart"
                                onClick={() =>
                                  mutate((ms) =>
                                    ms.map((x) =>
                                      x === m ? { ...x, heart: !x.heart } : x,
                                    ),
                                  )
                                }
                              >
                                <Heart size={17} />
                              </button>
                            )}
                          </article>
                        </div>
                      </Fragment>
                    );
                  })}
                {panel === "search" &&
                  !chat.messages.some((m) =>
                    m.text.toLowerCase().includes(find.toLowerCase()),
                  ) && <p className="empty">No messages found</p>}
              </div>
            </div>
            {error && !panel && (
              <button className="error" onClick={() => notify("")}>
                {error} ×
              </button>
            )}
            {chat.invite ? (
              <button
                className="primary"
                onClick={() =>
                  session?.client
                    .joinRoom(key)
                    .catch(() => notify("Unable to join"))
                }
              >
                Accept invitation
              </button>
            ) : (
              <footer onClick={(e) => e.stopPropagation()}>
                {!live && (
                  <>
                    <button
                      className="attach"
                      aria-label="Add photo"
                      onClick={() => file.current?.click()}
                    >
                      <Plus />
                    </button>
                    <input
                      hidden
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      ref={file}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (
                          f &&
                          f.size <= 10000000 &&
                          /^image\/(jpeg|png|webp)$/.test(f.type)
                        )
                          submit(URL.createObjectURL(f));
                        else if (f)
                          notify("Choose a JPG, PNG or WebP under 10 MB.");
                        e.target.value = "";
                      }}
                    />
                  </>
                )}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    submit();
                  }}
                >
                  <input
                    ref={input}
                    maxLength={4000}
                    disabled={busy}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder="Type a message…"
                  />
                  <button
                    type="button"
                    aria-label="Emoji"
                    onClick={() => pick(!emoji)}
                  >
                    <Smile />
                  </button>
                  {emoji && (
                    <div className="emoji">
                      {emojis.map((x) => (
                        <button
                          type="button"
                          key={x}
                          onClick={() => {
                            setDraft(draft + x);
                            input.current?.focus();
                          }}
                        >
                          {x}
                        </button>
                      ))}
                    </div>
                  )}
                </form>
                <button
                  className="send"
                  aria-label="Send"
                  onClick={() => {
                    if (draft.trim()) submit();
                    else input.current?.focus();
                  }}
                >
                  <SendHorizontal size={21} />
                </button>
              </footer>
            )}
          </>
        ) : (
          <div className="welcome">
            <MessageCircle />
            <h2>{status === "Connected" ? "Your family inbox" : status}</h2>
            <button onClick={() => show("New message")}>New message</button>
          </div>
        )}
      </section>
      {(image || (panel && panel !== "search")) && (
        <div className="overlay" onClick={close}>
          {image ? (
            <img alt="Shared photo" src={image} />
          ) : (
              <div
                className={panel === "Verify devices" ? "verify-dialog" : undefined}
              role="dialog"
              aria-label={panel}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="heading">
                <h2>{panel}</h2>
                <button onClick={close} aria-label="Close">
                  <X />
                </button>
              </div>
              {panel === "Verify devices" && chat && session && (
                <Devices client={session.client} people={chat.people} />
              )}
              {panel === "Conversation info" && chat && (
                <>
                  <h3>{chat.name}</h3>
                  {chat.people.map((n) => (
                    <div key={n} className="person">
                      <Avatar name={n} />
                      {n}
                    </div>
                  ))}
                  <button className="option" onClick={() => show("Privacy")}>
                    <ShieldCheck /> Privacy <ChevronRight />
                  </button>
                </>
              )}
              {panel === "Privacy" && (
                <>
                  <ShieldCheck color="#2576ed" size={38} />
                  <p>
                    {live
                      ? "Matrix end-to-end encryption is enabled for joined conversations. Use Verify devices to check and interactively verify devices. Verification is local to this account. This browser cannot currently recover previous message keys."
                      : "This local preview uses fictional conversations. Nothing you type is delivered or saved. Connect a self-hosted server to use encrypted messaging."}
                  </p>
                  {session && (
                    <p>
                      Device {session.device} · Ed25519
                      <br />
                      {session.key}
                    </p>
                  )}
                </>
              )}
              {panel === "Settings" && (
                <>
                  <button className="option" onClick={() => enlarge(!large)}>
                    Larger messages {large && <Check />}
                  </button>
                  <button className="option" onClick={() => show("Privacy")}>
                    Privacy & devices
                    <ChevronRight />
                  </button>
                  {live && session && (
                    <button className="option" onClick={() => show("Encryption recovery")}>
                      Encryption recovery status
                      <ChevronRight />
                    </button>
                  )}
                  <button
                    className="option"
                    onClick={() => (live ? logout() : location.reload())}
                  >
                    {live ? "Sign out" : "Reset preview"}
                    <LogOut />
                  </button>
                </>
              )}
              {panel === "Encryption recovery" && session && (
                <EncryptionRecoveryStatus
                  client={session.client}
                  userId={session.user}
                  deviceId={session.device}
                />
              )}
              {panel === "New message" && (
                <form onSubmit={start}>
                  {live ? (
                    <input
                      name="users"
                      required
                      placeholder="Family usernames, comma separated"
                    />
                  ) : (
                    Object.keys(portraits)
                      .filter((n) => n !== "Alex")
                      .map((n) => (
                        <button
                          className="person"
                          type="button"
                          key={n}
                          onClick={() =>
                            choose(
                              people.includes(n)
                                ? people.filter((x) => x !== n)
                                : [...people, n],
                            )
                          }
                        >
                          <Avatar name={n} />
                          {n}
                          {people.includes(n) && <Check />}
                        </button>
                      ))
                  )}
                  {(live || people.length > 1) && (
                    <input
                      name="name"
                      placeholder="Group name (optional)"
                      maxLength={60}
                    />
                  )}
                  <button
                    disabled={busy || (!live && !people.length)}
                    className="primary"
                  >
                    Start chat
                  </button>
                </form>
              )}
              {error && <p>{error}</p>}
            </div>
          )}
        </div>
      )}
    </main>
  );
}
