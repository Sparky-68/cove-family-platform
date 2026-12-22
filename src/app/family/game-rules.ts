/**
 * Rules for the small two-player games, shared by server, page and tests. A
 * game is only its list of moves; everything else is worked out from that, so
 * a phone can't claim a win the server doesn't agree with.
 */
export const GAMES = {
  connect4: { name: "Connect 4", columns: 7, rows: 6, line: 4, drops: true },
  noughts: { name: "Noughts & crosses", columns: 3, rows: 3, line: 3, drops: false },
} as const;
export type Kind = keyof typeof GAMES;
export const isKind = (value: unknown): value is Kind =>
  typeof value === "string" && Object.hasOwn(GAMES, value);

export type Board = {
  /** Row by row from the top: 0 first player, 1 second player, null empty. */
  cells: (0 | 1 | null)[];
  turn: 0 | 1;
  winner: 0 | 1 | null;
  /** The winning cells, to highlight. */
  line: number[];
  over: boolean;
};

/** Where a move lands, or -1. Connect 4 moves are columns, others are cells. */
function landing(kind: Kind, cells: Board["cells"], move: number): number {
  const { columns, rows, drops } = GAMES[kind];
  if (!Number.isInteger(move) || move < 0) return -1;
  if (!drops) return move < columns * rows && cells[move] === null ? move : -1;
  if (move >= columns) return -1;
  for (let row = rows - 1; row >= 0; row--)
    if (cells[row * columns + move] === null) return row * columns + move;
  return -1;
}

function winningLine(kind: Kind, cells: Board["cells"], last: number): number[] {
  const { columns, rows, line } = GAMES[kind];
  const player = cells[last];
  for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    const run = [last];
    for (const way of [1, -1])
      for (let n = 1; ; n++) {
        const x = (last % columns) + dx * way * n;
        const y = Math.floor(last / columns) + dy * way * n;
        if (x < 0 || y < 0 || x >= columns || y >= rows || cells[y * columns + x] !== player) break;
        run.push(y * columns + x);
      }
    if (run.length >= line) return run;
  }
  return [];
}

/** Play the moves in order. Null if any of them breaks the rules. */
export function play(kind: Kind, moves: number[]): Board | null {
  const { columns, rows } = GAMES[kind];
  const cells: Board["cells"] = Array(columns * rows).fill(null);
  let line: number[] = [];
  for (const [i, move] of moves.entries()) {
    const cell = line.length ? -1 : landing(kind, cells, move);
    if (cell < 0) return null;
    cells[cell] = (i % 2) as 0 | 1;
    line = winningLine(kind, cells, cell);
  }
  const winner = line.length ? (((moves.length - 1) % 2) as 0 | 1) : null;
  return {
    cells,
    turn: (moves.length % 2) as 0 | 1,
    winner,
    line,
    over: winner !== null || moves.length === cells.length,
  };
}

export type Standing = { name: string; won: number; drawn: number; lost: number };

/** League tables, one per game: most wins first, then fewest losses. */
export function league(
  games: { kind: Kind; first: string; second: string; moves: number[] }[],
): Record<Kind, Standing[]> {
  const tables = {} as Record<Kind, Standing[]>;
  for (const kind of Object.keys(GAMES) as Kind[]) {
    const people = new Map<string, Standing>();
    const of = (name: string) => {
      if (!people.has(name)) people.set(name, { name, won: 0, drawn: 0, lost: 0 });
      return people.get(name)!;
    };
    for (const g of games) {
      const board = g.kind === kind ? play(kind, g.moves) : null;
      if (!board?.over) continue;
      const players = [of(g.first), of(g.second)];
      if (board.winner === null) for (const p of players) p.drawn++;
      else {
        players[board.winner].won++;
        players[1 - board.winner].lost++;
      }
    }
    tables[kind] = [...people.values()].sort(
      (a, b) => b.won - a.won || a.lost - b.lost || b.drawn - a.drawn || a.name.localeCompare(b.name),
    );
  }
  return tables;
}
