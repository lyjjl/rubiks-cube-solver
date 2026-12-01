// Rubik's Cube solver entry for make.fun's "Build the best Rubik's Cube solver, 29 November 2026".
//
// Two-phase search (Kociemba) as cs0x7f's min2phase implements it, vendored in solver.js (GPL-3.0):
// symmetry-compressed move and pruning tables built at startup, phase-1 endpoints probed against
// phase 2, and a deterministic probe budget per instance (search counts probes, never the clock).
// Each found solution is replayed on an independent cubie model and simplified (same-face merge,
// commuting opposite faces), so the answer written is a verified, shorter equivalent sequence.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import m2p from './solver.js';

const IN = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// ---------------------------------------------------------------- cubie model (parse, turn, check)

const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14],
];

// U R F D L B, as cubie permutations (cubejs's BASIC, MIT).
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

type Cube = { cp: number[]; co: number[]; ep: number[]; eo: number[] };

function parseCube(s: string): Cube {
  const f = new Array<number>(54);
  for (let i = 0; i < 54; i++) f[i] = 'URFDLB'.indexOf(s[i]);
  const center = [f[4], f[13], f[22], f[31], f[40], f[49]];
  const col = f.map((c) => center.indexOf(c));
  const cp = new Array<number>(8);
  const co = new Array<number>(8);
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    for (; ori < 3; ori++) if (col[CORNER_FACELET[i][ori]] === 0 || col[CORNER_FACELET[i][ori]] === 3) break;
    const c1 = col[CORNER_FACELET[i][(ori + 1) % 3]];
    const c2 = col[CORNER_FACELET[i][(ori + 2) % 3]];
    let j = -1;
    for (let k = 0; k < 8; k++) if (c1 === ((CORNER_FACELET[k][1] / 9) | 0) && c2 === ((CORNER_FACELET[k][2] / 9) | 0)) { j = k; break; }
    cp[i] = j;
    co[i] = ori % 3;
  }
  const ep = new Array<number>(12);
  const eo = new Array<number>(12);
  for (let i = 0; i < 12; i++) {
    let j = -1;
    let o = 0;
    for (let k = 0; k < 12; k++) {
      const a = col[EDGE_FACELET[i][0]];
      const b = col[EDGE_FACELET[i][1]];
      if (a === ((EDGE_FACELET[k][0] / 9) | 0) && b === ((EDGE_FACELET[k][1] / 9) | 0)) { j = k; o = 0; break; }
      if (a === ((EDGE_FACELET[k][1] / 9) | 0) && b === ((EDGE_FACELET[k][0] / 9) | 0)) { j = k; o = 1; break; }
    }
    ep[i] = j;
    eo[i] = o;
  }
  return { cp, co, ep, eo };
}

function turn(c: Cube, m: number): void {
  const b = BASIC[(m / 3) | 0];
  for (let k = 0; k <= m % 3; k++) {
    const cp = new Array<number>(8);
    const co = new Array<number>(8);
    for (let to = 0; to < 8; to++) {
      const from = b.cp[to];
      cp[to] = c.cp[from];
      co[to] = (c.co[from] + b.co[to]) % 3;
    }
    c.cp = cp;
    c.co = co;
    const ep = new Array<number>(12);
    const eo = new Array<number>(12);
    for (let to = 0; to < 12; to++) {
      const from = b.ep[to];
      ep[to] = c.ep[from];
      eo[to] = (c.eo[from] + b.eo[to]) % 2;
    }
    c.ep = ep;
    c.eo = eo;
  }
}

function isSolved(c: Cube): boolean {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

const MOVE_FACE: Record<string, number> = { U: 0, R: 1, F: 2, D: 3, L: 4, B: 5 };
const MOVE_POWER: Record<string, number> = { '': 0, '2': 1, "'": 2 };
const POWER_TEXT = ['', '2', "'"];

function movesOf(text: string): number[] {
  const out: number[] = [];
  for (const token of text.trim().split(/\s+/)) {
    if (token === '') continue;
    const face = MOVE_FACE[token[0]];
    const power = MOVE_POWER[token.slice(1)];
    if (face === undefined || power === undefined) return [];
    out.push(face * 3 + power);
  }
  return out;
}

function textOf(moves: number[]): string {
  return moves.map((m) => 'URFDLB'[(m / 3) | 0] + POWER_TEXT[m % 3]).join(' ');
}

function solves(facelets: string, moves: number[]): boolean {
  const c = parseCube(facelets);
  for (const m of moves) turn(c, m);
  return isSolved(c);
}

const quarterTurns = (m: number): number => (m % 3 === 0 ? 1 : m % 3 === 1 ? 2 : 3);
const fromQuarterTurns = (face: number, quarters: number): number => face * 3 + (quarters === 1 ? 0 : quarters === 2 ? 1 : 2);

/** Same-face turns merged, opposite faces commuted to let them merge; the result replays identically. */
function simplify(moves: number[]): number[] {
  const a = moves.slice();
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i + 1 < a.length; i++) {
      const face = a[i] >> 2;
      if (face === (a[i + 1] >> 2)) {
        const quarters = (quarterTurns(a[i]) + quarterTurns(a[i + 1])) % 4;
        a.splice(i, 2);
        if (quarters !== 0) a.splice(i, 0, fromQuarterTurns(face, quarters));
        changed = true;
        break;
      }
      // a move on the opposite face commutes with this one: swap it back so the pair can merge
      if (i + 2 < a.length && Math.abs(face - (a[i + 1] >> 2)) === 3 && face === (a[i + 2] >> 2)) {
        const t = a[i + 1];
        a[i + 1] = a[i + 2];
        a[i + 2] = t;
        changed = true;
        break;
      }
    }
  }
  return a;
}

// ---------------------------------------------------------------- the solving schedule

const FIRST_PASS_PROBES = 8000;
const EXTRA_PROBES = 100000;
const EXTRA_INSTANCES = 5;

const search = new m2p.Search();
m2p.initFull();

const ids = readdirSync(IN).sort();
const faces = ids.map((id) => readFileSync(join(IN, id, 'cube.txt'), 'utf8').trim());
const best: number[] = ids.map(() => -1);
const bestMoves: number[][] = ids.map(() => []);

/** One bounded search for a shorter answer than the one held; keeps it only when it replays solved. */
function attempt(k: number, probes: number): void {
  const depth = best[k] < 0 ? 21 : best[k] - 1;
  if (depth < 0) return;
  const answer = search.solution(faces[k], depth, probes, probes);
  if (answer.startsWith('Error')) return;
  const moves = movesOf(answer);
  if (moves.length === 0 || (best[k] >= 0 && moves.length >= best[k])) return;
  if (!solves(faces[k], moves)) return;
  best[k] = moves.length;
  bestMoves[k] = moves;
}

for (let k = 0; k < ids.length; k++) attempt(k, FIRST_PASS_PROBES);

// The instances still furthest from par are where another probe buys the most: give them the rest.
const order = [...ids.keys()].sort((a, b) => best[b] - best[a] || a - b);
for (const k of order.slice(0, EXTRA_INSTANCES)) {
  if (best[k] > 14) attempt(k, EXTRA_PROBES);
}

for (let k = 0; k < ids.length; k++) {
  if (best[k] < 0) { // never expected: take the first answer the search finds, whatever its length
    const moves = movesOf(search.solution(faces[k], 21, 1e9, 0));
    if (moves.length > 0 && solves(faces[k], moves)) {
      best[k] = moves.length;
      bestMoves[k] = moves;
    }
  }
  const simplified = simplify(bestMoves[k]);
  const finalMoves = simplified.length <= best[k] && solves(faces[k], simplified) ? simplified : bestMoves[k];
  mkdirSync(join(OUT, ids[k]), { recursive: true });
  writeFileSync(join(OUT, ids[k], 'solution.txt'), textOf(finalMoves) + '\n');
}
