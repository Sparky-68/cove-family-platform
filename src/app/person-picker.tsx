"use client";
import { useEffect, useState } from "react";
import type { MatrixClient } from "matrix-js-sdk";
import { Check, Search } from "lucide-react";

type Person = { id: string; name: string };
const username = (id: string) => id.slice(1).split(":")[0];

/**
 * Choose who to write to. Only people the server knows can be chosen, so a
 * chat can't be started with a name nobody has.
 */
export function PersonPicker({
  client,
  known,
  chosen,
  choose,
}: {
  client: MatrixClient;
  /** Everyone already in a chat with this person. */
  known: string[];
  chosen: string[];
  choose: (ids: string[]) => void;
}) {
  const [term, setTerm] = useState("");
  const [found, setFound] = useState<{ term: string; people: Person[]; failed?: boolean }>();
  // Names of people picked from a search, for once the search is cleared.
  const [names, setNames] = useState<Record<string, string>>({});
  const typed = term.trim().replace(/^@/, "");

  useEffect(() => {
    if (!typed) return;
    let alive = true;
    const timer = setTimeout(() => {
      client.searchUserDirectory({ term: typed, limit: 20 }).then(
        ({ results }) =>
          alive &&
          setFound({
            term: typed,
            people: results.map((r) => ({
              id: r.user_id,
              name: r.display_name || username(r.user_id),
            })),
          }),
        () => alive && setFound({ term: typed, people: [], failed: true }),
      );
    }, 250);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [client, typed]);

  const me = client.getUserId();
  const people = new Map<string, Person>();
  for (const id of [...chosen, ...known]) {
    const name = names[id] || client.getUser(id)?.displayName || username(id);
    if (
      chosen.includes(id) ||
      `${name} ${username(id)}`.toLowerCase().includes(typed.toLowerCase())
    )
      people.set(id, { id, name });
  }
  const answered = found?.term === typed ? found : undefined;
  if (typed) for (const p of answered?.people ?? []) if (!people.has(p.id)) people.set(p.id, p);
  if (me) people.delete(me);

  return (
    <>
      <label className="field pickName">
        <Search size={17} />
        <input
          aria-label="Find someone"
          autoCapitalize="none"
          autoCorrect="off"
          placeholder="Find someone on COVE"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          // Enter would otherwise start the chat half way through typing.
          onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
        />
      </label>
      {[...people.values()].map((p) => (
        <button
          key={p.id}
          type="button"
          className="person"
          aria-pressed={chosen.includes(p.id)}
          onClick={() => {
            choose(
              chosen.includes(p.id) ? chosen.filter((x) => x !== p.id) : [...chosen, p.id],
            );
            setNames((all) => ({ ...all, [p.id]: p.name }));
            setTerm("");
          }}
        >
          <span className="avatar">{p.name[0]?.toUpperCase()}</span>
          <span>
            {p.name}
            {p.name.toLowerCase() !== username(p.id) && <small> {username(p.id)}</small>}
          </span>
          {chosen.includes(p.id) && <Check />}
        </button>
      ))}
      {typed && answered && ![...people.keys()].some((id) => !chosen.includes(id)) && (
        <p role="status">
          {answered.failed
            ? "Can't look up names right now. Try again in a moment."
            : `Nobody ${chosen.length ? "else " : ""}called “${term.trim()}” is on COVE. Check the spelling.`}
        </p>
      )}
      {!typed && !people.size && <p>Type the name of someone who has joined COVE.</p>}
    </>
  );
}
