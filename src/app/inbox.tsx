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
  Download,
  Heart,
  MessageCircle,
  Trash2,
  MapPin,
} from "lucide-react";
import { deleteChat, deleteForEveryone, deleteForMe } from "./deletions";
import { EmojiCheck } from "./devices";
import { LookPicker } from "./look";
import { MyDevices } from "./my-devices";
import { Family } from "./family/family";
import { PersonPicker } from "./person-picker";
import { PhotoView } from "./photo-view";
import { savePhoto, sendPhoto } from "./photos";
import { PlaceView, SendLocation } from "./send-location";
import { InstallHint } from "./install-hint";
import { Invites } from "./invites-panel";
import { NotificationOffer, Notifications } from "./notifications-panel";
import { renewPush } from "./push";
import { FirstRun } from "./first-run";
import { Recovery } from "./recovery-panel";
import { recoveryKeySlot } from "./recovery";
import { VerificationRequests } from "./verification-requests";
import { sample, portraits } from "./sample";
import {
  Chat,
  Message,
  SessionEnded,
  create,
  forgetAccount,
  login,
  resume,
  savedAccount,
  send,
  time,
} from "./messenger";
import { AuthenticityBadge } from "./authenticity";
function Brand() {
  return (
    <div className="brand">
      <img src="/logo.svg" alt="" />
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
export default function Inbox({
  live,
  joined,
}: {
  live: boolean;
  /** Someone who has just joined, signed in without typing it all again. */
  joined?: { user: string; password: string };
}) {
  // In memory only, for finishing set-up. Dropped as soon as that's done.
  const [typedPassword, setTypedPassword] = useState("");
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
    // Photos picked but not yet sent, so a wrong tap can be taken back.
    [offered, offer] = useState<{ file: File; url: string }[]>([]),
    [people, choose] = useState<string[]>([]),
    [large, enlarge] = useState(false),
    [reaction, react] = useState(""),
    [doomed, doom] = useState<Message>(),
    // The installed app reopens signed in; "waiting" hides the password form.
    [reopening, reopen] = useState<"" | "waiting" | "failed">(live ? "waiting" : "");
  const scroll = useRef<HTMLDivElement>(null),
    file = useRef<HTMLInputElement>(null),
    input = useRef<HTMLInputElement>(null);
  const chat = chats.find((c) => c.id === id) ?? (!id ? chats.find((c) => !c.deleted) : undefined),
    key = chat?.id || "",
    draft = drafts[key] || "";
  // Until the first sync lands the list is empty only because it hasn't loaded,
  // which looks exactly like lost messages. Say so instead.
  const loading = live && !chats.length && status !== "Connected";
  const loadingText =
    status === "Sync interrupted"
      ? "Can't reach the chat server yet. Still trying."
      : "Loading your messages…";
  const setDraft = (v: string) => write((d) => ({ ...d, [key]: v }));
  const visible = chats.filter(
    (c) =>
      // A deleted chat stays away until someone writes, or it's opened again.
      (!c.deleted || c.id === id) &&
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
    choose([]);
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
  async function enterAs(user: string, password: string) {
    wait(true);
    notify("");
    try {
      setSession(await login(user, password, setChats, setStatus));
      setTypedPassword(password);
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
  async function tryResume() {
    if (joined) {
      reopen("");
      return enterAs(joined.user, joined.password);
    }
    const account = savedAccount();
    if (!account) return reopen("");
    reopen("waiting");
    try {
      setSession(await resume(account, setChats, setStatus));
      reopen("");
    } catch (err) {
      if (err instanceof SessionEnded) {
        forgetAccount();
        notify(err.message);
        reopen("");
      } else {
        notify(
          err instanceof Error && err.message.length < 60
            ? err.message
            : "Can't reach COVE right now.",
        );
        reopen("failed");
      }
    }
  }
  const resumed = useRef(false);
  useEffect(() => {
    if (!live || resumed.current) return;
    resumed.current = true;
    void Promise.resolve().then(tryResume);
    // Once, when the app opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!session) return;
    renewPush(session.device).catch(() => {});
    // Phones freeze apps in the background; catch up at once on return.
    const back = () => {
      if (document.visibilityState === "visible") session.client.retryImmediately();
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [session]);
  // The number on the app icon.
  const unread = chats.filter((c) => c.unread).length;
  useEffect(() => {
    if (!live || status !== "Connected" || !navigator.setAppBadge) return;
    (unread ? navigator.setAppBadge(unread) : navigator.clearAppBadge()).catch(() => {});
  }, [live, status, unread]);
  // A message arriving in the chat you're looking at has been read. Without
  // this the phone keeps notifying about it.
  const lastId = chat?.messages.at(-1)?.id;
  useEffect(() => {
    if (!session || !mobile || !id) return;
    const seen = () => {
      const e = session.client.getRoom(id)?.getLiveTimeline().getEvents().at(-1);
      if (document.visibilityState === "visible" && e && !e.status)
        session.client.sendReadReceipt(e).catch(() => {});
    };
    seen();
    document.addEventListener("visibilitychange", seen);
    return () => document.removeEventListener("visibilitychange", seen);
  }, [session, mobile, id, lastId]);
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
    await enterAs(String(data.get("user")), String(data.get("password")));
  }
  async function logout() {
    forgetAccount();
    // The decoded recovery key lives in memory only; clear it on sign-out.
    recoveryKeySlot.clear();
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
  function withdraw() {
    for (const p of offered) URL.revokeObjectURL(p.url);
    offer([]);
    notify("");
  }
  async function sendPhotos() {
    if (busy) return;
    if (!session) {
      for (const p of offered) void submit(p.url);
      return offer([]);
    }
    wait(true);
    notify("");
    let left = offered;
    try {
      // One at a time, in order. Whatever fails stays here to try again.
      while (left.length) {
        await sendPhoto(session.client, key, session.device, left[0].file);
        URL.revokeObjectURL(left[0].url);
        left = left.slice(1);
        offer(left);
      }
    } catch {
      notify("That photo didn't send. Check your signal and try again.");
    } finally {
      wait(false);
    }
  }
  async function removeMessage(m: Message) {
    if (busy) return;
    wait(true);
    notify("");
    try {
      if (!session) mutate((ms) => ms.filter((x) => x.id !== m.id));
      else if (m.from === "You") await deleteForEveryone(session.client, key, m.id, m.photo);
      else await deleteForMe(session.client, key, m.id, m.photo);
      close();
    } catch {
      notify("That didn't work, so nothing was deleted. Check your signal and try again.");
    } finally {
      wait(false);
    }
  }
  async function removeChat() {
    if (busy) return;
    wait(true);
    notify("");
    try {
      if (session) await deleteChat(session.client, key);
      else setChats((cs) => cs.filter((c) => c.id !== key));
      setDraft("");
      select("");
      open(false);
      close();
    } catch {
      notify("That didn't work, so nothing was deleted. Check your signal and try again.");
    } finally {
      wait(false);
    }
  }
  async function start(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget),
      name = String(data.get("name") ?? "").trim();
    wait(true);
    try {
      if (session) {
        if (!people.length) return;
        const users = people.map((p) => p.slice(1).split(":")[0]);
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
      notify("Couldn't start the chat. Try again in a moment.");
    } finally {
      wait(false);
    }
  }
  if (live && !session && reopening)
    return (
      <main className="login">
        <form>
          <Brand />
          <p>{reopening === "waiting" ? "Opening COVE…" : error}</p>
          {reopening === "failed" && (
            <button type="button" className="primary" onClick={tryResume}>
              Try again
            </button>
          )}
        </form>
      </main>
    );
  if (live && !session)
    return (
      <main className="login">
        <form onSubmit={signin}>
          <Brand />
          <InstallHint />
          <h2>Family sign in</h2>
          <p>Use the username and password you picked when you joined.</p>
          <input
            name="user"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
            placeholder="Username"
          />
          <input
            type="password"
            name="password"
            required
            autoComplete="current-password"
            placeholder="Password"
          />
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
          {session && (
            <Family
              device={session.device}
              user={session.user}
              people={chats.flatMap((c) => c.people)}
              chats={chats.filter((c) => !c.invite && !c.deleted && c.people.length > 1)}
              sayHome={(id) => send(session.client, id, "🏠 I'm home!")}
            />
          )}
        </div>
        <div className="list">
          {session && <NotificationOffer device={session.device} />}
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
                      {(last?.pic || last?.photo) && <Picture size={15} />}
                      {last?.place && <MapPin size={15} />}
                      {c.invite
                        ? "Invitation"
                        : last?.text ||
                          (last?.pic || last?.photo
                            ? "Photo"
                            : last?.place
                              ? "Location"
                              : "No messages yet")}
                    </span>
                    {!!c.unread && <b>{c.unread}</b>}
                  </span>
                </span>
              </button>
            );
          })}
          {!visible.length && (
            <p className="empty">
              {loading
                ? loadingText
                : filter === "Unread"
                ? "All caught up"
                : chats.every((c) => c.deleted)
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
              <button className="security" onClick={() => show("Privacy")}>
                <LockKeyhole size={14} />
                {live ? "Encrypted" : "Private preview"}
              </button>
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
                            onClick={(e) => {
                              // Not when they were selecting words to copy.
                              if (!live || String(getSelection())) return;
                              e.stopPropagation();
                              react(reaction === m.id ? "" : m.id);
                            }}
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
                            {/* The emoji check is optional, so not having done it isn't a warning. */}
                            {!mine && m.trust && m.trust !== "unverified" && (
                              <AuthenticityBadge state={m.trust} />
                            )}
                            {m.photo && session && (
                              <PhotoView
                                photo={m.photo}
                                device={session.device}
                                zoom={zoom}
                              />
                            )}
                            {m.place && <PlaceView place={m.place} />}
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
                            {live && (
                              <button
                                aria-label="Delete message"
                                className={"bin" + (reaction === m.id ? " shown" : "")}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  doom(m);
                                  show("Delete message");
                                }}
                              >
                                <Trash2 size={17} />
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
                            {!live && reaction === m.id && (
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
                <button
                  className="attach"
                  aria-label="Add photo"
                  disabled={busy}
                  onClick={() => file.current?.click()}
                >
                  <Plus />
                </button>
                {session && (
                  <button
                    className="attach"
                    aria-label="Send my location"
                    disabled={busy}
                    onClick={() => {
                      close();
                      show("Send my location");
                    }}
                  >
                    <MapPin />
                  </button>
                )}
                <input
                  hidden
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp"
                  ref={file}
                  onChange={(e) => {
                    const files = [...(e.target.files ?? [])].slice(0, 10);
                    offer(files.map((f) => ({ file: f, url: URL.createObjectURL(f) })));
                    e.target.value = "";
                  }}
                />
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
            <h2>
              {loading
                ? loadingText
                : status === "Connected"
                  ? "Your family inbox"
                  : status}
            </h2>
            {loading ? (
              <p>This can take a few minutes after a server restart.</p>
            ) : (
              <button onClick={() => show("New message")}>New message</button>
            )}
          </div>
        )}
      </section>
      {offered.length > 0 && (
        <div className="overlay">
          <div role="dialog" aria-label="Send photos">
            <div className="heading">
              <h2>To {chat?.name}</h2>
              <button onClick={withdraw} disabled={busy} aria-label="Close">
                <X />
              </button>
            </div>
            <div className="offered">
              {offered.map((p) => (
                <img key={p.url} src={p.url} alt="Photo to send" />
              ))}
            </div>
            {error && <p role="alert">{error}</p>}
            <button className="primary" disabled={busy} onClick={() => void sendPhotos()}>
              {busy ? "Sending…" : offered.length > 1 ? `Send ${offered.length} photos` : "Send photo"}
            </button>
          </div>
        </div>
      )}
      {(image || (panel && panel !== "search")) && (
        <div className="overlay" onClick={close}>
          {image ? (
            <>
              <img alt="Shared photo" src={image} />
              <button
                className="savePhoto"
                onClick={(e) => {
                  e.stopPropagation();
                  void savePhoto(image);
                }}
              >
                <Download size={18} /> Save
              </button>
            </>
          ) : (
            <div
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
              {panel === "Conversation info" && chat && (
                <>
                  <h3>{chat.name}</h3>
                  {session &&
                    !chat.group &&
                    chat.people
                      .filter((p) => p !== session.user)
                      .map((p) => (
                        <EmojiCheck
                          key={p}
                          client={session.client}
                          person={p}
                          name={session.client.getUser(p)?.displayName || p}
                          roomId={key}
                        />
                      ))}
                  {chat.people.map((n) => (
                    <div key={n} className="person">
                      <Avatar name={n} />
                      {n}
                    </div>
                  ))}
                  <button className="option" onClick={() => show("Privacy")}>
                    <ShieldCheck /> Privacy <ChevronRight />
                  </button>
                  {!chat.invite && (
                    <button className="option danger" onClick={() => show("Delete chat")}>
                      <Trash2 size={20} /> Delete chat
                    </button>
                  )}
                </>
              )}
              {panel === "Send my location" && chat && session && (
                <SendLocation
                  key={key}
                  client={session.client}
                  room={key}
                  to={chat.name}
                  group={chat.group}
                  done={close}
                />
              )}
              {panel === "Delete message" && doomed && (
                <>
                  <blockquote>{doomed.photo || doomed.pic ? "Photo" : doomed.place ? "Location" : doomed.text}</blockquote>
                  <p>
                    {doomed.from === "You"
                      ? "This takes it out of the chat for everyone, and can't be undone. Someone may already have seen or saved it."
                      : "This takes it off your COVE only, and can't be undone. Everyone else in the chat still has it."}
                  </p>
                  <button
                    className="primary destroy"
                    disabled={busy}
                    onClick={() => void removeMessage(doomed)}
                  >
                    {busy ? "Deleting…" : doomed.from === "You" ? "Delete for everyone" : "Delete for me"}
                  </button>
                </>
              )}
              {panel === "Delete chat" && chat && (
                <>
                  <h3>{chat.name}</h3>
                  <p>
                    This clears the whole chat from your COVE, on every phone and computer you use.
                    It can&apos;t be undone.
                  </p>
                  <p>
                    Everyone else keeps their copy. If someone writes in it again, it comes back with
                    only the new messages.
                  </p>
                  <button
                    className="primary destroy"
                    disabled={busy}
                    onClick={() => void removeChat()}
                  >
                    {busy ? "Deleting…" : "Delete chat"}
                  </button>
                </>
              )}
              {panel === "Privacy" && (
                <>
                  <ShieldCheck color="#2576ed" size={38} />
                  <p>
                    {live
                      ? "Matrix end-to-end encryption is enabled for joined conversations. Only you and the people in a chat can read it. To be certain nobody is pretending to be someone else, open Conversation info and do the emoji check with them."
                      : "This local preview uses fictional conversations. Nothing you type is delivered or saved. Connect a self-hosted server to use encrypted messaging."}
                  </p>
                  {session && (
                    <Recovery client={session.client} user={session.user} />
                  )}
                  {session && <MyDevices client={session.client} />}
                </>
              )}
              {panel === "Settings" && (
                <>
                  {session && <Notifications device={session.device} />}
                  {session && <Invites device={session.device} />}
                  <button className="option" onClick={() => enlarge(!large)}>
                    Larger messages {large && <Check />}
                  </button>
                  <LookPicker />
                  <button className="option" onClick={() => show("Privacy")}>
                    Privacy & devices
                    <ChevronRight />
                  </button>
                  <button
                    className="option"
                    onClick={() => (live ? logout() : location.reload())}
                  >
                    {live ? "Sign out" : "Reset preview"}
                    <LogOut />
                  </button>
                </>
              )}
              {panel === "New message" && (
                <form onSubmit={start}>
                  {session ? (
                    <PersonPicker
                      client={session.client}
                      known={chats.flatMap((c) => c.people)}
                      chosen={people}
                      choose={choose}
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
                  {people.length > 1 && (
                    <input
                      name="name"
                      placeholder="Group name (optional)"
                      maxLength={60}
                    />
                  )}
                  <button
                    disabled={busy || !people.length}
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
      {session && status === "Connected" && (
        <FirstRun client={session.client} user={session.user} password={typedPassword} />
      )}
      {session && (
        <VerificationRequests
          client={session.client}
          queue={session.verificationQueue}
        />
      )}
    </main>
  );
}
