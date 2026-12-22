"use client";
import { useState } from "react";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { GAMES, play, type Kind } from "./game-rules";
import type { Call } from "./family";
import { League } from "./league";

export type Game = {
  id: string;
  kind: Kind;
  first: string;
  second: string;
  moves: number[];
  over: boolean;
};

const boardOf = (g: Game) => play(g.kind, g.moves)!;
export const isMyTurn = (g: Game, me: string) =>
  !g.over && [g.first, g.second][boardOf(g).turn] === me;

function summary(g: Game, me: string) {
  const board = boardOf(g);
  const other = g.first === me ? g.second : g.first;
  if (board.winner !== null)
    return [g.first, g.second][board.winner] === me ? "You won! 🎉" : `${other} won`;
  if (board.over) return "It's a draw";
  return isMyTurn(g, me) ? "Your turn" : `Waiting for ${other}`;
}

export function Games({
  call,
  me,
  people,
  games,
  setGames,
}: {
  call: Call;
  me: string;
  people: string[];
  games: Game[];
  setGames: (games: Game[]) => void;
}) {
  const [id, setId] = useState("");
  const [kind, setKind] = useState<Kind>();
  const [table, setTable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(method: string, query: string, body?: unknown) {
    if (busy) return null;
    setBusy(true);
    setError("");
    const r = await call(`/api/games${query}`, method, body);
    setBusy(false);
    // 409: the board moved on; the next refresh shows how.
    if (!r.ok) {
      if (r.status !== 409) setError("That didn't work. Try again.");
      return null;
    }
    const next = (r.data as { games: Game[] }).games;
    setGames(next);
    return next;
  }
  async function start(k: Kind, opponent: string) {
    const known = new Set(games.map((g) => g.id));
    const next = await run("POST", "", { kind: k, opponent });
    if (!next) return;
    setKind(undefined);
    setId(next.find((g) => !known.has(g.id))?.id ?? "");
  }

  const game = games.find((g) => g.id === id);
  if (game) {
    const { columns, drops } = GAMES[game.kind];
    const board = boardOf(game);
    const mine = isMyTurn(game, me);
    const other = game.first === me ? game.second : game.first;
    return (
      <div className="game">
        <button className="option goBack" onClick={() => setId("")}>
          <ArrowLeft size={18} /> {GAMES[game.kind].name} with {other}
        </button>
        <p role="status">{summary(game, me)}</p>
        <div className={`board ${game.kind}`} style={{ gridTemplateColumns: `repeat(${columns}, 1fr)` }}>
          {board.cells.map((cell, i) => {
            const move = drops ? i % columns : i;
            const free = drops ? board.cells[move] === null : cell === null;
            return (
              <button
                key={i}
                disabled={!mine || busy || !free}
                aria-label={`${drops ? `Column ${move + 1}` : `Square ${i + 1}`}, ${
                  cell === null ? "empty" : [game.first, game.second][cell]
                }`}
                className={`${cell === null ? "" : `p${cell}`} ${board.line.includes(i) ? "won" : ""}`}
                onClick={() => void run("PUT", `?id=${game.id}`, { move, after: game.moves.length })}
              >
                {!drops && cell !== null && (cell ? "O" : "X")}
              </button>
            );
          })}
        </div>
        {error && <p role="alert">{error}</p>}
        {board.over ? (
          <button className="primary" disabled={busy} onClick={() => void start(game.kind, other)}>
            Play again
          </button>
        ) : (
          <button
            className="option"
            disabled={busy}
            onClick={() => void run("DELETE", `?id=${game.id}`).then((ok) => ok && setId(""))}
          >
            End this game
          </button>
        )}
      </div>
    );
  }

  if (kind)
    return (
      <>
        <button className="option goBack" onClick={() => setKind(undefined)}>
          <ArrowLeft size={18} /> {GAMES[kind].name}
        </button>
        <p>{people.length ? "Who do you want to play?" : "Start a chat with someone first, then you can play them."}</p>
        {people.map((p) => (
          <button className="option" key={p} disabled={busy} onClick={() => void start(kind, p)}>
            {p} <ChevronRight />
          </button>
        ))}
        {error && <p role="alert">{error}</p>}
      </>
    );

  if (table)
    return (
      <>
        <button className="option goBack" onClick={() => setTable(false)}>
          <ArrowLeft size={18} /> League table
        </button>
        <League call={call} me={me} />
      </>
    );

  return (
    <>
      <button className="option" onClick={() => setTable(true)}>
        🏆 League table <ChevronRight />
      </button>
      {games.map((g) => (
        <button className="option" key={g.id} onClick={() => setId(g.id)}>
          <span className="what">
            {GAMES[g.kind].name} with {g.first === me ? g.second : g.first}
            <small>{summary(g, me)}</small>
          </span>
          <ChevronRight />
        </button>
      ))}
      <h3>New game</h3>
      {(Object.keys(GAMES) as Kind[]).map((k) => (
        <button className="option" key={k} onClick={() => setKind(k)}>
          {GAMES[k].name} <ChevronRight />
        </button>
      ))}
    </>
  );
}
