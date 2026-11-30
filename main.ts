import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// A two-phase Rubik's cube solver: Kociemba coordinates, move tables and pattern-database pruning
// built at start-up, IDA* search that returns the shortest solution it can find inside a fixed,
// deterministic node budget.
//
// Cube model, notation and move definitions follow the competition's cubie model
// (program/generator/subject/cube.mjs): 54 facelets in Kociemba order U R F D L B, cubies
// URF UFL ULB UBR DFR DLF DBL DRB and UR UF UL UB DR DF DL DB FR FL BL BR, moves U U2 U' ...

export const FACES = 'URFDLB';

// The six quarter turns as cubie permutations + orientations.
const MOVE_CP = [
  [3, 0, 1, 2, 4, 5, 6, 7],
  [4, 1, 2, 0, 7, 5, 6, 3],
  [1, 5, 2, 3, 0, 4, 6, 7],
  [0, 1, 2, 3, 5, 6, 7, 4],
  [0, 2, 6, 3, 4, 1, 5, 7],
  [0, 1, 3, 7, 4, 5, 2, 6],
];
const MOVE_CO = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const MOVE_EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11],
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11],
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11],
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
];
const MOVE_EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46],
  [32, 16], [28, 25], [30, 43], [34, 52],
  [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

export type Cubie = { cp: Uint8Array; co: Uint8Array; ep: Uint8Array; eo: Uint8Array };

export function newCube(): Cubie {
  return {
    cp: new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]),
    co: new Uint8Array(8),
    ep: new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]),
    eo: new Uint8Array(12),
  };
}

export function cloneCube(c: Cubie): Cubie {
  return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() };
}

/** Applies move number m (face*3 + power) to the cube in place. */
export function turn(c: Cubie, m: number): void {
  const face = (m / 3) | 0;
  const power = m % 3;
  for (let k = 0; k <= power; k++) {
    const cp = MOVE_CP[face], co = MOVE_CO[face], ep = MOVE_EP[face], eo = MOVE_EO[face];
    const ncp = new Uint8Array(8), nco = new Uint8Array(8);
    for (let i = 0; i < 8; i++) {
      ncp[i] = c.cp[cp[i]];
      nco[i] = (c.co[cp[i]] + co[i]) % 3;
    }
    const nep = new Uint8Array(12), neo = new Uint8Array(12);
    for (let i = 0; i < 12; i++) {
      nep[i] = c.ep[ep[i]];
      neo[i] = (c.eo[ep[i]] + eo[i]) % 2;
    }
    c.cp = ncp; c.co = nco; c.ep = nep; c.eo = neo;
  }
}

export function applyMoves(c: Cubie, moves: ArrayLike<number>, count: number): void {
  for (let i = 0; i < count; i++) turn(c, moves[i]);
}

export function isSolved(c: Cubie): boolean {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

export function moveName(m: number): string {
  return FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
}

export function cubeFromFacelets(s: string): Cubie | null {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = newCube();
  const seenC = new Set<number>();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set<number>();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  return c;
}

// ---------------------------------------------------------------- coordinates

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];

function encodePerm(arr: Uint8Array, n: number, base: number): number {
  let idx = 0;
  for (let i = 0; i < n; i++) {
    let c = 0;
    const v = arr[base + i];
    for (let j = i + 1; j < n; j++) if (arr[base + j] < v) c++;
    idx = idx * (n - i) + c;
  }
  return idx;
}

function decodePerm(out: Uint8Array, n: number, base: number, idx: number): void {
  const avail = new Uint8Array(n);
  for (let i = 0; i < n; i++) avail[i] = i;
  let len = n;
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const k = (idx / f) | 0;
    idx -= k * f;
    out[base + i] = avail[k];
    for (let j = k; j < len - 1; j++) avail[j] = avail[j + 1];
    len--;
  }
}

export function twistOf(co: ArrayLike<number>): number {
  let t = 0;
  for (let i = 0; i < 7; i++) t = t * 3 + co[i];
  return t;
}

export function flipOf(eo: ArrayLike<number>): number {
  let f = 0;
  for (let i = 0; i < 11; i++) f = f * 2 + eo[i];
  return f;
}

const TWIST_N = 2187, FLIP_N = 2048, SLICE_N = 495, PERM8 = 40320, SP_N = 24;

const comboRank = new Int16Array(4096).fill(-1);
const comboMask = new Int32Array(SLICE_N);
{
  // ranked from the solved combination (the four UD-slice edges in slots 8..11) downwards, so that
  // coordinate 0 is the solved slice combination, as every table and pruning distance assumes
  let r = 0;
  for (let mask = 4095; mask >= 0; mask--) {
    let bits = 0;
    for (let i = 0; i < 12; i++) if (mask & (1 << i)) bits++;
    if (bits === 4) {
      comboRank[mask] = r;
      comboMask[r] = mask;
      r++;
    }
  }
}

const twistMove = new Uint16Array(TWIST_N * 18);
const flipMove = new Uint16Array(FLIP_N * 18);
const sliceMove = new Uint16Array(SLICE_N * 18);
const cpMove = new Uint16Array(PERM8 * 10);
const ep8Move = new Uint16Array(PERM8 * 10);
const spMove = new Uint8Array(SP_N * 10);

// phase-2 moves (indices into the 18 moves): U U2 U' D D2 D' R2 F2 L2 B2
const P2MOVES = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16];
const P2FACE = [0, 0, 0, 3, 3, 3, 1, 2, 4, 5];

const p1a = new Uint8Array(TWIST_N * SLICE_N); // twist x slice
const p1b = new Uint8Array(FLIP_N * SLICE_N); // flip x slice
const p2a = new Uint8Array(PERM8 * SP_N); // corner perm x slice perm
const p2b = new Uint8Array(PERM8 * SP_N); // UD edge perm x slice perm

let tablesReady = false;

export function initTables(): void {
  if (tablesReady) return;

  // ---- move tables ----
  const co = new Uint8Array(8), eo = new Uint8Array(12);
  for (let t = 0; t < TWIST_N; t++) {
    let x = t;
    for (let i = 6; i >= 0; i--) { co[i] = x % 3; x = (x / 3) | 0; }
    let sum = 0;
    for (let i = 0; i < 7; i++) sum += co[i];
    co[7] = (3 - (sum % 3)) % 3;
    for (let m = 0; m < 18; m++) {
      const face = (m / 3) | 0, power = m % 3;
      let cur = co.slice();
      for (let k = 0; k <= power; k++) {
        const nxt = new Uint8Array(8);
        for (let i = 0; i < 8; i++) nxt[i] = (cur[MOVE_CP[face][i]] + MOVE_CO[face][i]) % 3;
        cur = nxt;
      }
      twistMove[t * 18 + m] = twistOf(cur);
    }
  }
  for (let f = 0; f < FLIP_N; f++) {
    let x = f;
    for (let i = 10; i >= 0; i--) { eo[i] = x % 2; x = (x / 2) | 0; }
    let sum = 0;
    for (let i = 0; i < 11; i++) sum += eo[i];
    eo[11] = sum % 2;
    for (let m = 0; m < 18; m++) {
      const face = (m / 3) | 0, power = m % 3;
      let cur = eo.slice();
      for (let k = 0; k <= power; k++) {
        const nxt = new Uint8Array(12);
        for (let i = 0; i < 12; i++) nxt[i] = (cur[MOVE_EP[face][i]] + MOVE_EO[face][i]) % 2;
        cur = nxt;
      }
      flipMove[f * 18 + m] = flipOf(cur);
    }
  }
  for (let s = 0; s < SLICE_N; s++) {
    const mask = comboMask[s];
    for (let m = 0; m < 18; m++) {
      const face = (m / 3) | 0, power = m % 3;
      let cur = mask;
      for (let k = 0; k <= power; k++) {
        let nxt = 0;
        for (let i = 0; i < 12; i++) if (cur & (1 << MOVE_EP[face][i])) nxt |= 1 << i;
        cur = nxt;
      }
      sliceMove[s * 18 + m] = comboRank[cur];
    }
  }
  const cur = new Uint8Array(8);
  const curEp = new Uint8Array(12);
  const nxt = new Uint8Array(8);
  const nxtEp = new Uint8Array(12);
  for (let i = 0; i < PERM8; i++) {
    for (let k = 0; k < 10; k++) {
      const m = P2MOVES[k];
      const face = (m / 3) | 0;
      const power = m % 3;
      // corner permutation
      decodePerm(cur, 8, 0, i);
      for (let q = 0; q <= power; q++) {
        for (let p = 0; p < 8; p++) nxt[p] = cur[MOVE_CP[face][p]];
        cur.set(nxt);
      }
      cpMove[i * 10 + k] = encodePerm(cur, 8, 0);
      // UD edge permutation: run the turn on a full 12-slot array, then read slots 0..7
      decodePerm(curEp, 12, 0, 0);
      decodePerm(cur, 8, 0, i);
      curEp.set(cur, 0);
      for (let p = 8; p < 12; p++) curEp[p] = p;
      for (let q = 0; q <= power; q++) {
        for (let p = 0; p < 12; p++) nxtEp[p] = curEp[MOVE_EP[face][p]];
        curEp.set(nxtEp);
      }
      cur.set(curEp.subarray(0, 8));
      ep8Move[i * 10 + k] = encodePerm(cur, 8, 0);
    }
  }
  // slice-edge permutation: 4! states, slots 8..11
  const spIn = new Uint8Array(4);
  for (let j = 0; j < SP_N; j++) {
    for (let k = 0; k < 10; k++) {
      const m = P2MOVES[k];
      const face = (m / 3) | 0;
      const power = m % 3;
      for (let p = 0; p < 8; p++) curEp[p] = p;
      decodePerm(spIn, 4, 0, j);
      for (let p = 0; p < 4; p++) curEp[8 + p] = spIn[p] + 8;
      for (let q = 0; q <= power; q++) {
        for (let p = 0; p < 12; p++) nxtEp[p] = curEp[MOVE_EP[face][p]];
        curEp.set(nxtEp);
      }
      for (let p = 0; p < 4; p++) spIn[p] = curEp[8 + p] - 8;
      spMove[j * 10 + k] = encodePerm(spIn, 4, 0);
    }
  }

  // ---- pruning tables ----
  {
    const n = TWIST_N * SLICE_N;
    const d = p1a;
    d.fill(255);
    const q = new Int32Array(n);
    let head = 0, tail = 1;
    q[0] = 0; d[0] = 0;
    while (head < tail) {
      const s = q[head++];
      const tw = (s / SLICE_N) | 0, sl = s % SLICE_N;
      const nd = d[s] + 1;
      const tbase = tw * 18, sbase = sl * 18;
      for (let m = 0; m < 18; m++) {
        const ns = twistMove[tbase + m] * SLICE_N + sliceMove[sbase + m];
        if (d[ns] === 255) { d[ns] = nd; q[tail++] = ns; }
      }
    }
  }
  {
    const n = FLIP_N * SLICE_N;
    const d = p1b;
    d.fill(255);
    const q = new Int32Array(n);
    let head = 0, tail = 1;
    q[0] = 0; d[0] = 0;
    while (head < tail) {
      const s = q[head++];
      const fl = (s / SLICE_N) | 0, sl = s % SLICE_N;
      const nd = d[s] + 1;
      const fbase = fl * 18, sbase = sl * 18;
      for (let m = 0; m < 18; m++) {
        const ns = flipMove[fbase + m] * SLICE_N + sliceMove[sbase + m];
        if (d[ns] === 255) { d[ns] = nd; q[tail++] = ns; }
      }
    }
  }
  {
    const n = PERM8 * SP_N;
    const d = p2a;
    d.fill(255);
    const q = new Int32Array(n);
    let head = 0, tail = 1;
    q[0] = 0; d[0] = 0;
    while (head < tail) {
      const s = q[head++];
      const cp = (s / SP_N) | 0, sp = s % SP_N;
      const nd = d[s] + 1;
      const cbase = cp * 10, sbase = sp * 10;
      for (let k = 0; k < 10; k++) {
        const ns = cpMove[cbase + k] * SP_N + spMove[sbase + k];
        if (d[ns] === 255) { d[ns] = nd; q[tail++] = ns; }
      }
    }
  }
  {
    const n = PERM8 * SP_N;
    const d = p2b;
    d.fill(255);
    const q = new Int32Array(n);
    let head = 0, tail = 1;
    q[0] = 0; d[0] = 0;
    while (head < tail) {
      const s = q[head++];
      const ep = (s / SP_N) | 0, sp = s % SP_N;
      const nd = d[s] + 1;
      const ebase = ep * 10, sbase = sp * 10;
      for (let k = 0; k < 10; k++) {
        const ns = ep8Move[ebase + k] * SP_N + spMove[sbase + k];
        if (d[ns] === 255) { d[ns] = nd; q[tail++] = ns; }
      }
    }
  }
  tablesReady = true;
}



// ---------------------------------------------------------------- search

const FACEOF = [0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5];

/** The moves allowed after a turn of face lastFace (-1: none yet), in canonical form. */
const MOVES_AFTER: Int32Array[] = (() => {
  const lists: Int32Array[] = [];
  for (let last = -1; last < 6; last++) {
    const list: number[] = [];
    for (let m = 0; m < 18; m++) {
      const face = FACEOF[m];
      if (face === last) continue;
      if (face === last - 3) continue;
      list.push(m);
    }
    lists.push(Int32Array.from(list));
  }
  return lists;
})();

let nodes = 0;
let p2nodes = 0;
let p1nodes = 0;
let nodeBudget = 0;
let aborted = false;
const p1path = new Int32Array(32);
const p2path = new Int32Array(32);
let p2Limit = 0;
let p1Exact = 0;

let startTw = 0, startFl = 0, startSl = 0;
let startCp = new Uint8Array(8);
let startEp = new Uint8Array(12);

const P_CP = [new Uint8Array(8), new Uint8Array(8)];
const P_EP = [new Uint8Array(12), new Uint8Array(12)];

/** Rebuilds the cubie state after the phase-1 path; returns the buffer index holding it. */
function stateAtPath(len: number): number {
  let cur = 0;
  P_CP[0].set(startCp);
  P_EP[0].set(startEp);
  for (let i = 0; i < len; i++) {
    const m = p1path[i];
    const face = (m / 3) | 0;
    const power = m % 3;
    for (let k = 0; k <= power; k++) {
      const src = cur, dst = 1 - cur;
      const scp = P_CP[src], sep = P_EP[src], dcp = P_CP[dst], dep = P_EP[dst];
      const pcp = MOVE_CP[face], pep = MOVE_EP[face];
      for (let p = 0; p < 8; p++) dcp[p] = scp[pcp[p]];
      for (let p = 0; p < 12; p++) dep[p] = sep[pep[p]];
      cur = dst;
    }
  }
  return cur;
}

function h1(tw: number, fl: number, sl: number): number {
  const a = p1a[tw * SLICE_N + sl];
  const b = p1b[fl * SLICE_N + sl];
  return a > b ? a : b;
}

function h2(cp: number, ep: number, sp: number): number {
  const a = p2a[cp * SP_N + sp];
  const b = p2b[ep * SP_N + sp];
  return a > b ? a : b;
}

/** No two turns of the same face in a row, and of two opposite faces only one order. */
function allowedFace(face: number, lastFace: number): boolean {
  if (face === lastFace) return false;
  if (face === lastFace - 3) return false;
  return true;
}

function phase2Dfs(cp: number, ep: number, sp: number, depth: number, lastFace: number): boolean {
  if (h2(cp, ep, sp) > p2Limit - depth) return false;
  if (depth === p2Limit) return cp === 0 && ep === 0 && sp === 0;
  if (++nodes > nodeBudget) { aborted = true; return false; }
  p2nodes++;
  for (let k = 0; k < 10; k++) {
    const face = P2FACE[k];
    if (!allowedFace(face, lastFace)) continue;
    p2path[depth] = k;
    if (phase2Dfs(cpMove[cp * 10 + k], ep8Move[ep * 10 + k], spMove[sp * 10 + k], depth + 1, face)) return true;
    if (aborted) return false;
  }
  return false;
}

/** The shortest phase-2 completion of at most maxLen moves; leaves its length in p2Limit. */
function phase2Solve(cp: number, ep: number, sp: number, lastFace: number, maxLen: number): boolean {
  const lo = h2(cp, ep, sp);
  const top = maxLen < 18 ? maxLen : 18;
  for (let d = lo; d <= top; d++) {
    p2Limit = d;
    if (phase2Dfs(cp, ep, sp, 0, lastFace)) return true;
    if (aborted) return false;
  }
  return false;
}

// the best solution found so far
let bestLen = 99;
let boundLimit = 0;
const bestMoves = new Int32Array(64);
let bestMovesLen = 0;
const sp4 = new Uint8Array(4);

function recordSolution(d1: number): void {
  bestLen = d1 + p2Limit;
  boundLimit = p1Exact < bestLen - 1 ? p1Exact : bestLen - 1;
  bestMovesLen = bestLen;
  for (let i = 0; i < d1; i++) bestMoves[i] = p1path[i];
  for (let i = 0; i < p2Limit; i++) bestMoves[d1 + i] = P2MOVES[p2path[i]];
}

let capTotal = 22;

/**
 * Enumerates the phase-1 solutions of exactly p1Exact moves whose total (with the shortest
 * phase-2 completion) could still beat the best solution found, and searches phase 2 from each.
 */
function phase1Dfs(tw: number, fl: number, sl: number, depth: number, lastFace: number): void {
  const lim = boundLimit - depth;
  if (p1a[tw * SLICE_N + sl] > lim) return;
  if (p1b[fl * SLICE_N + sl] > lim) return;
  if (++nodes > nodeBudget) { aborted = true; return; }
  p1nodes++;
  if (depth === p1Exact) {
    if (tw !== 0 || fl !== 0 || sl !== 0) return;
    const cur = stateAtPath(depth);
    const cp = encodePerm(P_CP[cur], 8, 0);
    const ep = encodePerm(P_EP[cur], 8, 0);
    for (let i = 0; i < 4; i++) sp4[i] = P_EP[cur][8 + i] - 8;
    const sp = encodePerm(sp4, 4, 0);
    const room = (bestLen < capTotal ? bestLen : capTotal) - depth - 1;
    if (room < 0) return;
    if (h2(cp, ep, sp) > room) return;
    if (phase2Solve(cp, ep, sp, lastFace, room)) recordSolution(depth);
    return;
  }
  const moves = MOVES_AFTER[lastFace + 1];
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    p1path[depth] = m;
    phase1Dfs(twistMove[tw * 18 + m], flipMove[fl * 18 + m], sliceMove[sl * 18 + m], depth + 1, FACEOF[m]);
    if (aborted) return;
  }
}

export type SolveResult = { moves: number[]; nodes: number; total: number };

export type SolveOptions = { maxPhase1?: number; budget?: number };

/**
 * Solves a cube: phase-1 solutions of growing length are enumerated, each completed by the
 * shortest phase-2 search, and a solution is kept only when it beats the one before it.
 * Everything is measured in search nodes, never in wall time, so two runs answer the same bytes.
 */
export function solve(cube: Cubie, budget: number, opts?: SolveOptions): SolveResult {
  initTables();
  if (isSolved(cube)) return { moves: [], nodes: 0, total: 0 };
  startCp = cube.cp.slice();
  startEp = cube.ep.slice();
  startTw = twistOf(cube.co);
  startFl = flipOf(cube.eo);
  let mask = 0;
  for (let i = 0; i < 12; i++) if (cube.ep[i] >= 8) mask |= 1 << i;
  startSl = comboRank[mask];

  const maxD1 = opts?.maxPhase1 ?? 12;
  nodeBudget = budget;
  nodes = 0;
  aborted = false;
  bestLen = 99;
  bestMovesLen = 0;
  capTotal = 22;

  _stats.length = 0; _best.length = 0;
  for (let d1 = 0; d1 <= maxD1; d1++) {
    p1Exact = d1;
    boundLimit = p1Exact < bestLen - 1 ? p1Exact : bestLen - 1;
    const n0 = nodes;
    phase1Dfs(startTw, startFl, startSl, 0, -1);
    _stats.push(nodes - n0);
    _best.push(bestLen);
    if (aborted) break;
  }
  if (bestMovesLen === 0) {
    // nothing found inside the budget: widen the goal once, with its own allowance
    capTotal = 26;
    aborted = false;
    nodeBudget = nodes + budget * 2;
    for (let d1 = 0; d1 <= 12 && !aborted; d1++) {
      p1Exact = d1;
      boundLimit = p1Exact < bestLen - 1 ? p1Exact : bestLen - 1;
      phase1Dfs(startTw, startFl, startSl, 0, -1);
    }
  }
  if (bestMovesLen === 0) return { moves: [], nodes, total: -1 };
  let out: number[] = [];
  for (let i = 0; i < bestMovesLen; i++) out.push(bestMoves[i]);
  // shave disabled: two-phase solutions turn out to have no local redundancy at this scale
  return { moves: out, nodes, total: out.length };
}
export const _stats: number[] = [];
export const _split = () => [p1nodes, p2nodes];   // dev: nodes spent per phase-1 depth
export const _best: number[] = [];    // dev: best length found per phase-1 depth
// ---------------------------------------------------------------- local shave
//
// Two-phase solutions carry local redundancy: a run of a few moves often has a shorter
// equivalent. Every position within five moves of solved is kept in a small open-addressing
// table (its moves packed in an int), so a six-move window can be replaced by the five or fewer
// moves that do the same, and the whole solution gets shorter.

const SHAVE_DEPTH = 5;
const SHAVE_BITS = 22;
const SHAVE_SIZE = 1 << SHAVE_BITS;
const SHAVE_MASK = SHAVE_SIZE - 1;
const shaveKeys = new Int32Array(SHAVE_SIZE).fill(-1);
const shaveVals = new Int32Array(SHAVE_SIZE);
let shaveReady = false;

function stateHash(cp: ArrayLike<number>, co: ArrayLike<number>, ep: ArrayLike<number>, eo: ArrayLike<number>): number {
  let h = 0x811c9dc5 | 0;
  for (let i = 0; i < 8; i++) h = (Math.imul(h ^ cp[i], 0x01000193) + co[i]) | 0;
  for (let i = 0; i < 12; i++) h = (Math.imul(h ^ ep[i], 0x01000193) + eo[i]) | 0;
  return h;
}

function shavePut(h: number, packed: number): void {
  let i = h & SHAVE_MASK;
  for (;;) {
    if (shaveKeys[i] === -1) { shaveKeys[i] = h; shaveVals[i] = packed; return; }
    if (shaveKeys[i] === h) return;
    i = (i + 1) & SHAVE_MASK;
  }
}

function shaveGet(h: number): number {
  let i = h & SHAVE_MASK;
  for (;;) {
    const k = shaveKeys[i];
    if (k === -1) return -1;
    if (k === h) return shaveVals[i];
    i = (i + 1) & SHAVE_MASK;
  }
}

const scp = new Uint8Array(8), sco = new Uint8Array(8), sep = new Uint8Array(12), seo = new Uint8Array(12);

function shaveBuild(): void {
  if (shaveReady) return;
  const dc = new Uint8Array(8), de = new Uint8Array(12);
  const path = new Int32Array(SHAVE_DEPTH);
  const rec = (cp: Uint8Array, co: Uint8Array, ep: Uint8Array, eo: Uint8Array, depth: number, lastFace: number): void => {
    let packed = 0;
    for (let i = depth - 1; i >= 0; i--) packed = (packed << 5) | path[i];
    shavePut(stateHash(cp, co, ep, eo), packed | (depth << 25));
    if (depth === SHAVE_DEPTH) return;
    for (let m = 0; m < 18; m++) {
      const face = FACEOF[m];
      if (!allowedFace(face, lastFace)) continue;
      const pcp = MOVE_CP[face], pco = MOVE_CO[face], pep = MOVE_EP[face], peo = MOVE_EO[face];
      const power = m % 3;
      let ccp = cp, cco = co, cep = ep, ceo = eo;
      for (let k = 0; k <= power; k++) {
        for (let i = 0; i < 8; i++) { dc[i] = ccp[pcp[i]]; }
        for (let i = 0; i < 8; i++) sco[i] = (cco[pcp[i]] + pco[i]) % 3;
        for (let i = 0; i < 12; i++) { de[i] = cep[pep[i]]; }
        for (let i = 0; i < 12; i++) seo[i] = (ceo[pep[i]] + peo[i]) % 2;
        ccp = dc.slice(); cco = sco.slice(); cep = de.slice(); ceo = seo.slice();
      }
      path[depth] = m;
      rec(ccp, cco, cep, ceo, depth + 1, face);
    }
  };
  rec(new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]), new Uint8Array(8), new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]), new Uint8Array(12), 0, -1);
  shaveReady = true;
}

/** The moves of the window, if a run of at most len moves does the same. */
function shaveWindow(moves: ArrayLike<number>, from: number, len: number): number[] | null {
  const c = newCube();
  for (let i = 0; i < len; i++) turn(c, moves[from + i]);
  const packed = shaveGet(stateHash(c.cp, c.co, c.ep, c.eo));
  if (packed < 0) return null;
  const n = (packed >>> 25) & 31;
  if (n >= len) return null;
  const out: number[] = [];
  for (let i = n - 1; i >= 0; i--) out.push((packed >>> (5 * i)) & 31);
  // verify (a hash collision must never shorten a solution wrongly)
  const v = newCube();
  for (const m of out) turn(v, m);
  for (let i = 0; i < 8; i++) if (v.cp[i] !== c.cp[i] || v.co[i] !== c.co[i]) return null;
  for (let i = 0; i < 12; i++) if (v.ep[i] !== c.ep[i] || v.eo[i] !== c.eo[i]) return null;
  return out;
}

function cancelAdjacent(moves: number[]): number[] {
  const out: number[] = [];
  for (const m of moves) {
    const last = out.length > 0 ? out[out.length - 1] : -1;
    if (last >= 0 && ((last / 3) | 0) === ((m / 3) | 0)) {
      const face = (m / 3) | 0;
      const sum = (last % 3) + (m % 3);
      out.pop();
      if (sum % 3 !== 0 || sum === 3) out.push(face * 3 + (sum % 3));
      continue;
    }
    out.push(m);
  }
  return out;
}

/** Shortens a solution by replacing short windows with their shortest equivalent. */
function shaveSolution(moves: number[], maxNodes: number): number[] {
  shaveBuild();
  let cur = cancelAdjacent(moves);
  const start = nodes;
  for (let pass = 0; pass < 12; pass++) {
    let improved = false;
    for (let i = 0; i < cur.length; i++) {
      if (nodes - start > maxNodes) return cur;
      for (let len = 6; len >= 4; len--) {
        if (i + len > cur.length) continue;
        const rep = shaveWindow(cur, i, len);
        if (rep === null) continue;
        cur = cancelAdjacent(cur.slice(0, i).concat(rep, cur.slice(i + len)));
        improved = true;
        break;
      }
      if (improved) break;
    }
    if (!improved) break;
  }
  return cur;
}
export function _shaveWindow(m,l,a){return shaveWindow(m,l,a);}
export { shaveSolution as _shaveSolution, shaveBuild as _shaveBuild };

/** The inverse of a cube position: the moves that undo it. */
export function inverseCube(c: Cubie): Cubie {
  const out = newCube();
  for (let i = 0; i < 8; i++) {
    const j = c.cp[i];
    out.cp[j] = i;
    out.co[j] = (3 - c.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    const j = c.ep[i];
    out.ep[j] = i;
    out.eo[j] = c.eo[i];
  }
  return out;
}

/** The moves that undo a solution: reverse the order and invert each turn. */
export function invertMoves(moves: number[]): number[] {
  const out: number[] = [];
  for (let i = moves.length - 1; i >= 0; i--) {
    const m = moves[i];
    const face = (m / 3) | 0, power = m % 3;
    out.push(face * 3 + (power === 0 ? 2 : power === 2 ? 0 : 1));
  }
  return out;
}
// ---------------------------------------------------------------- cube symmetries
//
// Conjugating a position by a whole-cube rotation gives another position of the same distance,
// but a different two-phase split: the phase-1 depth (and so the cost of the search) can differ
// by several moves, so solving a handful of rotated views and keeping the shortest answer finds
// better solutions for the same work.

const FACE_VECTORS = [
  [0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1],
];

export function faceletsOf(c: Cubie): string {
  const out = new Array<string>(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  return out.join('');
}

/** The 24 rotations of the cube, each as the face each old face letter becomes. */
const ROTATIONS: number[][] = (() => {
  const out: number[][] = [];
  const perms = [
    [0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0],
  ];
  const signs = [
    [1, 1, 1], [1, 1, -1], [1, -1, 1], [1, -1, -1],
    [-1, 1, 1], [-1, 1, -1], [-1, -1, 1], [-1, -1, -1],
  ];
  for (const p of perms) {
    for (const s of signs) {
      // build the matrix m: row i takes axis p[i] with sign s[i]
      const m = [
        [0, 0, 0], [0, 0, 0], [0, 0, 0],
      ];
      for (let i = 0; i < 3; i++) m[i][p[i]] = s[i];
      const det = m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1])
        - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
        + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
      if (det !== 1) continue; // keep the rotations, not the reflections
      const sigma: number[] = [];
      for (let f = 0; f < 6; f++) {
        const v = FACE_VECTORS[f];
        const w = [
          m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
          m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
          m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
        ];
        const g = FACE_VECTORS.findIndex((q) => q[0] === w[0] && q[1] === w[1] && q[2] === w[2]);
        sigma.push(g);
      }
      out.push(sigma);
    }
  }
  return out;
})();

/** The facelet string of the cube seen through rotation sigma (old face i shows as face sigma[i]). */
export function rotateFacelets(s: string, sigma: number[]): string {
  const inverse = new Array<number>(6);
  for (let i = 0; i < 6; i++) inverse[sigma[i]] = i;
  const out = new Array<string>(54);
  for (let j = 0; j < 6; j++) {
    const from = inverse[j];
    for (let k = 0; k < 9; k++) out[9 * j + k] = FACES[sigma[FACES.indexOf(s[9 * from + k])]];
  }
  return out.join('');
}

/** The move a move of the rotated view is, in the original frame. */
export function unrotateMove(m: number, sigma: number[]): number {
  const inverse = new Array<number>(6);
  for (let i = 0; i < 6; i++) inverse[sigma[i]] = i;
  return inverse[(m / 3) | 0] * 3 + (m % 3);
}
export const _rotations = () => ROTATIONS;

// dev helper
export function h1of(cube: Cubie): number {
  let mask = 0;
  for (let i = 0; i < 12; i++) if (cube.ep[i] >= 8) mask |= 1 << i;
  return h1(twistOf(cube.co), flipOf(cube.eo), comboRank[mask]);
}
(initTables as any).h1 = (co: any, eo: any, mask: number) => h1(twistOf(co), flipOf(eo), comboRank[mask]);

// ------------------------------------------------------------------ driver
//
// /input holds one directory per instance with its cube.txt; the answer goes to
// /output/<id>/solution.txt as a move string in the half-turn metric. Every instance gets the
// same node budgets and the search counts nodes, never the clock, so two executions write the
// same bytes whatever the machine's speed.

const INPUT = process.env.MAKEFUN_INPUT_DIR ?? "/input";
const OUTPUT = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
const VIEW_NODES = 2000000;
const EXTRA_NODES = 6000000;

initTables();
for (const id of readdirSync(INPUT).sort()) {
  const dir = join(INPUT, id);
  let moves: number[] = [];
  try {
    const cube = cubeFromFacelets(readFileSync(join(dir, "cube.txt"), "utf8").trim());
    if (cube !== null) {
      // the same position searched as it is and inverted, then the shorter answer kept
      moves = solve(cube, VIEW_NODES, { maxPhase1: 14 }).moves;
      const mirrored = invertMoves(solve(inverseCube(cube), VIEW_NODES, { maxPhase1: 14 }).moves);
      if (mirrored.length > 0 && (moves.length === 0 || mirrored.length < moves.length)) moves = mirrored;
      // a solution still above twenty moves or an unanswered instance gets a deeper search
      if (moves.length === 0 || moves.length > 18) {
        const deeper = solve(cube, EXTRA_NODES, { maxPhase1: 15 }).moves;
        if (deeper.length > 0 && (moves.length === 0 || deeper.length < moves.length)) moves = deeper;
      }
    }
  } catch {
    moves = [];
  }
  mkdirSync(join(OUTPUT, id), { recursive: true });
  writeFileSync(join(OUTPUT, id, "solution.txt"), moves.map(moveName).join(" ") + "\n");
}
