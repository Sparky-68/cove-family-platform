"use client";
import { useEffect, useState } from "react";
import { GAMES, type Kind, type Standing } from "./game-rules";
import type { Call } from "./family";

export function League({ call, me }: { call: Call; me: string }) {
  const [tables, setTables] = useState<Record<Kind, Standing[]>>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    void call("/api/games/league").then((r) => {
      if (!alive) return;
      if (r.ok) setTables((r.data as { league: Record<Kind, Standing[]> }).league);
      else setFailed(true);
    });
    return () => {
      alive = false;
    };
  }, [call]);

  if (!tables) return <p>{failed ? "Can't load the league right now." : "Loading…"}</p>;
  const played = (Object.keys(GAMES) as Kind[]).filter((k) => tables[k].length);
  if (!played.length) return <p>No finished games yet. Who&apos;s going first?</p>;
  return played.map((k) => (
    <table className="league" key={k}>
      <caption>{GAMES[k].name}</caption>
      <thead>
        <tr>
          <th scope="col">Player</th>
          <th scope="col">Won</th>
          <th scope="col">Drawn</th>
          <th scope="col">Lost</th>
        </tr>
      </thead>
      <tbody>
        {tables[k].map((s, i) => (
          <tr key={s.name} className={s.name === me ? "me" : ""}>
            <th scope="row">
              {["🥇", "🥈", "🥉"][i] ?? `${i + 1}.`} {s.name === me ? "You" : s.name}
            </th>
            <td>{s.won}</td>
            <td>{s.drawn}</td>
            <td>{s.lost}</td>
          </tr>
        ))}
      </tbody>
    </table>
  ));
}
