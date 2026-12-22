"use client";
import { useEffect, useRef, useState } from "react";
import { Check, ChevronRight } from "lucide-react";

export type HomeChat = { id: string; name: string };
const CHOICE = "cove.home.chat";

/**
 * "I'm home": an ordinary encrypted message to one chosen chat. It knows
 * nothing about where the phone is; it only says what the person tapped.
 */
export function Home({
  chats,
  send,
}: {
  chats: HomeChat[];
  send: (chat: string) => Promise<void>;
}) {
  // Remembered on this phone, so after the first time it takes one tap.
  const [chosen] = useState(() => chats.find((c) => c.id === localStorage.getItem(CHOICE)));
  const [state, setState] = useState<"choose" | "sending" | "sent" | "failed">(
    chosen ? "sending" : "choose",
  );
  const [chat, setChat] = useState(chosen);
  const started = useRef(false);

  function tell(c: HomeChat) {
    setChat(c);
    setState("sending");
    localStorage.setItem(CHOICE, c.id);
    send(c.id).then(
      () => setState("sent"),
      () => setState("failed"),
    );
  }
  useEffect(() => {
    if (!chosen || started.current) return;
    started.current = true;
    void Promise.resolve().then(() => tell(chosen));
    // Once, when opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (state === "choose")
    return (
      <>
        <p>{chats.length ? "Who should know? COVE remembers for next time." : "Start a chat first, then you can tell them you're home."}</p>
        {chats.map((c) => (
          <button className="option" key={c.id} onClick={() => tell(c)}>
            {c.name} <ChevronRight />
          </button>
        ))}
      </>
    );
  return (
    <>
      <p role="status" className="told">
        {state === "sent" && <Check size={20} />}
        {state === "sending" ? "Telling" : state === "sent" ? "Told" : "Couldn't tell"} {chat!.name}
        {state === "sending" ? "…" : ""}
      </p>
      {state === "failed" && (
        <button className="primary" onClick={() => tell(chat!)}>
          Try again
        </button>
      )}
      {state !== "sending" && (
        <button
          className="option"
          onClick={() => {
            localStorage.removeItem(CHOICE);
            setState("choose");
          }}
        >
          Tell someone else <ChevronRight />
        </button>
      )}
    </>
  );
}
