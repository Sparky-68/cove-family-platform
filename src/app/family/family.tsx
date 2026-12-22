"use client";
import { useCallback, useEffect, useState } from "react";
import { CalendarDays, Gamepad2, House, X } from "lucide-react";
import { Calendar } from "./calendar";
import { Home, type HomeChat } from "./home";
import { Games, isMyTurn, type Game } from "./games";

/** Same-origin JSON call that carries this device's session. */
export type Call = (
  path: string,
  method?: string,
  body?: unknown,
) => Promise<{ ok: boolean; status: number; data: unknown }>;

/** The Calendar, Games and I'm home buttons above the chats, and what they open. */
export function Family({
  device,
  user,
  people,
  chats,
  sayHome,
}: {
  device: string;
  user: string;
  people: string[];
  chats: HomeChat[];
  sayHome: (chat: string) => Promise<void>;
}) {
  const [open, setOpen] = useState<"" | "Calendar" | "Games" | "I'm home">("");
  const [games, setGames] = useState<Game[]>([]);
  const me = user.slice(1).split(":")[0];

  const call = useCallback<Call>(
    async (path, method = "GET", body) => {
      try {
        const r = await fetch(path, {
          method,
          headers: { "X-Cove-Device": device, "Content-Type": "application/json" },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        return { ok: r.ok, status: r.status, data: await r.json() };
      } catch {
        return { ok: false, status: 0, data: null };
      }
    },
    [device],
  );

  // Quick while a game is on screen, slow otherwise, and never in the background.
  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (document.visibilityState !== "visible") return;
      const r = await call("/api/games");
      if (alive && r.ok) setGames((r.data as { games: Game[] }).games);
    };
    void load();
    const timer = setInterval(load, open === "Games" ? 3000 : 60000);
    document.addEventListener("visibilitychange", load);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [call, open]);

  // Tapping a "your turn" notification lands here.
  useEffect(() => {
    const show = (e: MessageEvent) => {
      if (e.data?.open === "games") setOpen("Games");
    };
    navigator.serviceWorker?.addEventListener("message", show);
    if (new URLSearchParams(location.search).get("open") === "games") {
      history.replaceState(null, "", "/");
      void Promise.resolve().then(() => setOpen("Games"));
    }
    return () => navigator.serviceWorker?.removeEventListener("message", show);
  }, []);

  const turns = games.filter((g) => isMyTurn(g, me)).length;
  const others = [...new Set(people.map((p) => p.slice(1).split(":")[0]))]
    .filter((p) => p && p !== me)
    .sort();

  return (
    <>
      <div className="family">
        <button onClick={() => setOpen("Calendar")}>
          <CalendarDays size={18} /> Calendar
        </button>
        <button onClick={() => setOpen("Games")}>
          <Gamepad2 size={18} /> Games
          {turns > 0 && <b aria-label={`${turns} waiting for you`}>{turns}</b>}
        </button>
        <button onClick={() => setOpen("I'm home")}>
          <House size={18} /> I&apos;m home
        </button>
      </div>
      {open && (
        <div className="overlay" onClick={() => setOpen("")}>
          <div role="dialog" aria-label={open} onClick={(e) => e.stopPropagation()}>
            <div className="heading">
              <h2>{open}</h2>
              <button aria-label="Close" onClick={() => setOpen("")}>
                <X />
              </button>
            </div>
            {open === "Calendar" ? (
              <Calendar call={call} />
            ) : open === "I'm home" ? (
              <Home chats={chats} send={sayHome} />
            ) : (
              <Games call={call} me={me} people={others} games={games} setGames={setGames} />
            )}
          </div>
        </div>
      )}
    </>
  );
}
