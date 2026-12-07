// Rubik's cube solver for make.fun rubiks-cube-solver-01: Kociemba two-phase search, run over several views of the
// cube (three whole-cube rotations, each for the cube and its inverse), each also tried after a few free pre-moves.
// Everything is counted in search nodes, never in seconds, so two executions write the same bytes.
//   mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------------------------------------------------------
// Cubie model. Notation is the contest's: faces U R F D L B, move = face * 3 + power (0 quarter, 1 half, 2 counter).
// ---------------------------------------------------------------------------------------------------------------
const FACES = 'URFDLB';
const [URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB] = [0, 1, 2, 3, 4, 5, 6, 7];
const [UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const Z8 = [0, 0, 0, 0, 0, 0, 0, 0];
const Z12 = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const BASIC = [
  { cp: [UBR, URF, UFL, ULB, DFR, DLF, DBL, DRB], co: Z8, ep: [UB, UR, UF, UL, DR, DF, DL, DB, FR, FL, BL, BR], eo: Z12 },
  { cp: [DFR, UFL, ULB, URF, DRB, DLF, DBL, UBR], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [FR, UF, UL, UB, BR, DF, DL, DB, DR, FL, BL, UR], eo: Z12 },
  { cp: [UFL, DLF, ULB, UBR, URF, DFR, DBL, DRB], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [UR, FL, UL, UB, DR, FR, DL, DB, UF, DF, BL, BR], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [URF, UFL, ULB, UBR, DLF, DBL, DRB, DFR], co: Z8, ep: [UR, UF, UL, UB, DF, DL, DB, DR, FR, FL, BL, BR], eo: Z12 },
  { cp: [URF, ULB, DBL, UBR, DFR, UFL, DLF, DRB], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [UR, UF, BL, UB, DR, DF, FL, DB, FR, UL, DL, BR], eo: Z12 },
  { cp: [URF, UFL, UBR, DRB, DFR, DLF, ULB, DBL], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [UR, UF, UL, BR, DR, DF, DL, BL, FR, FL, UB, DB], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

function identity() {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: Z8.slice(), ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: Z12.slice() };
}
// a then b (the contest's convention: result[to] = a[b.perm[to]])
function mul(a, b) {
  const r = identity();
  for (let t = 0; t < 8; t++) {
    const f = b.cp[t];
    r.cp[t] = a.cp[f];
    r.co[t] = (a.co[f] + b.co[t]) % 3;
  }
  for (let t = 0; t < 12; t++) {
    const f = b.ep[t];
    r.ep[t] = a.ep[f];
    r.eo[t] = (a.eo[f] + b.eo[t]) % 2;
  }
  return r;
}
function inverse(a) {
  const r = identity();
  for (let t = 0; t < 8; t++) {
    r.cp[a.cp[t]] = t;
    r.co[a.cp[t]] = (3 - a.co[t]) % 3;
  }
  for (let t = 0; t < 12; t++) {
    r.ep[a.ep[t]] = t;
    r.eo[a.ep[t]] = a.eo[t];
  }
  return r;
}
const MOVE = [];
for (let f = 0; f < 6; f++) {
  let c = identity();
  for (let p = 0; p < 3; p++) {
    c = mul(c, BASIC[f]);
    MOVE.push(c);
  }
}

// facelet tables (Kociemba order)
const fi = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [fi('U', 9), fi('R', 1), fi('F', 3)], [fi('U', 7), fi('F', 1), fi('L', 3)], [fi('U', 1), fi('L', 1), fi('B', 3)], [fi('U', 3), fi('B', 1), fi('R', 3)],
  [fi('D', 3), fi('F', 9), fi('R', 7)], [fi('D', 1), fi('L', 9), fi('F', 7)], [fi('D', 7), fi('B', 9), fi('L', 7)], [fi('D', 9), fi('R', 9), fi('B', 7)],
];
const EDGE_FACELET = [
  [fi('U', 6), fi('R', 2)], [fi('U', 8), fi('F', 2)], [fi('U', 4), fi('L', 2)], [fi('U', 2), fi('B', 2)],
  [fi('D', 6), fi('R', 8)], [fi('D', 2), fi('F', 8)], [fi('D', 4), fi('L', 8)], [fi('D', 8), fi('B', 8)],
  [fi('F', 6), fi('R', 4)], [fi('F', 4), fi('L', 6)], [fi('B', 6), fi('L', 4)], [fi('B', 4), fi('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function fromFacelets(s) {
  const c = identity();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    const c1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const c2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === c1 && cc[2] === c2);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    c.ep[i] = j;
    c.eo[i] = o;
  }
  return c;
}
function toFacelets(c) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  return out.join('');
}

// ---------------------------------------------------------------------------------------------------------------
// Whole-cube rotation about the URF diagonal, derived from the facelets' 3-D positions (no hand-written tables).
// ---------------------------------------------------------------------------------------------------------------
// per face: outward normal, picture-right and picture-down vectors (as in the contest's net)
const FACE_FRAME = [
  { n: [0, 1, 0], r: [1, 0, 0], d: [0, 0, 1] }, // U
  { n: [1, 0, 0], r: [0, 0, -1], d: [0, -1, 0] }, // R
  { n: [0, 0, 1], r: [1, 0, 0], d: [0, -1, 0] }, // F
  { n: [0, -1, 0], r: [1, 0, 0], d: [0, 0, -1] }, // D
  { n: [-1, 0, 0], r: [0, 0, 1], d: [0, -1, 0] }, // L
  { n: [0, 0, -1], r: [-1, 0, 0], d: [0, -1, 0] }, // B
];
const rot = (v) => [v[2], v[0], v[1]]; // 120 degrees about (1,1,1)
function faceletGeometry() {
  const geo = [];
  for (let f = 0; f < 6; f++) {
    const { n, r, d } = FACE_FRAME[f];
    for (let k = 0; k < 9; k++) {
      const row = (k / 3) | 0;
      const col = k % 3;
      const p = [0, 1, 2].map((i) => n[i] + (col - 1) * r[i] + (row - 1) * d[i]);
      geo.push({ p, n });
    }
  }
  return geo;
}
function buildRotation() {
  const geo = faceletGeometry();
  const key = (p, n) => p.join(',') + '|' + n.join(',');
  const index = new Map(geo.map((g, i) => [key(g.p, g.n), i]));
  const faceMap = FACE_FRAME.map((fr) => FACE_FRAME.findIndex((o) => o.n.join() === rot(fr.n).join()));
  const dest = geo.map((g) => index.get(key(rot(g.p), rot(g.n))));
  return { dest, faceMap };
}
const ROT = buildRotation();
function rotateFacelets(s) {
  const out = new Array(54);
  for (let i = 0; i < 54; i++) out[ROT.dest[i]] = FACES[ROT.faceMap[FACES.indexOf(s[i])]];
  return out.join('');
}

// ---------------------------------------------------------------------------------------------------------------
// Coordinates, move tables, pruning tables.
// ---------------------------------------------------------------------------------------------------------------
const N_TWIST = 2187;
const N_FLIP = 2048;
const N_SLICE = 495;
const N_PERM8 = 40320;
const SLICE_GOAL_MASK = 0xf00;

function twistOf(co) {
  let t = 0;
  for (let i = 0; i < 7; i++) t = t * 3 + co[i];
  return t;
}
function flipOf(eo) {
  let t = 0;
  for (let i = 0; i < 11; i++) t = t * 2 + eo[i];
  return t;
}
function maskOf(ep) {
  let m = 0;
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) m |= 1 << i;
  return m;
}
const MASK_TO_IDX = new Int16Array(4096).fill(-1);
const IDX_TO_MASK = [];
for (let m = 0; m < 4096; m++) {
  let c = 0;
  for (let b = 0; b < 12; b++) c += (m >> b) & 1;
  if (c === 4) {
    MASK_TO_IDX[m] = IDX_TO_MASK.length;
    IDX_TO_MASK.push(m);
  }
}
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
function rankPerm(a, off, n) {
  let r = 0;
  for (let i = 0; i < n - 1; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (a[off + j] < a[off + i]) c++;
    r += c * FACT[n - 1 - i];
  }
  return r;
}
function unrankPerm(r, n) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const out = [];
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const q = (r / f) | 0;
    r -= q * f;
    out.push(avail.splice(q, 1)[0]);
  }
  return out;
}

const P2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16]; // U U2 U' D D2 D' R2 L2 F2 B2
const twistMove = new Uint16Array(N_TWIST * 18); // [coord * 18 + m]
const flipMove = new Uint16Array(N_FLIP * 18);
const sliceMove = new Uint16Array(N_SLICE * 18);
const cpMove2 = new Uint16Array(N_PERM8 * 10); // [coord * 10 + j]
const epMove2 = new Uint16Array(N_PERM8 * 10);
const spMove2 = new Uint8Array(24 * 10);
const prunTS = new Uint8Array(N_TWIST * N_SLICE);
const prunFS = new Uint8Array(N_FLIP * N_SLICE);
const prunTF = new Uint8Array(N_TWIST * N_FLIP);
const prunCS = new Uint8Array(N_PERM8 * 24);
const prunES = new Uint8Array(N_PERM8 * 24);

function buildTables() {
  for (let t = 0; t < N_TWIST; t++) {
    const co = new Array(8);
    let x = t;
    let s = 0;
    for (let i = 6; i >= 0; i--) {
      co[i] = x % 3;
      x = (x / 3) | 0;
      s += co[i];
    }
    co[7] = (3 - (s % 3)) % 3;
    for (let m = 0; m < 18; m++) {
      const mv = MOVE[m];
      const nc = new Array(8);
      for (let to = 0; to < 8; to++) nc[to] = (co[mv.cp[to]] + mv.co[to]) % 3;
      twistMove[t * 18 + m] = twistOf(nc);
    }
  }
  for (let t = 0; t < N_FLIP; t++) {
    const eo = new Array(12);
    let x = t;
    let s = 0;
    for (let i = 10; i >= 0; i--) {
      eo[i] = x & 1;
      x >>= 1;
      s += eo[i];
    }
    eo[11] = s & 1;
    for (let m = 0; m < 18; m++) {
      const mv = MOVE[m];
      const ne = new Array(12);
      for (let to = 0; to < 12; to++) ne[to] = (eo[mv.ep[to]] + mv.eo[to]) % 2;
      flipMove[t * 18 + m] = flipOf(ne);
    }
  }
  for (let i = 0; i < N_SLICE; i++) {
    const mask = IDX_TO_MASK[i];
    for (let m = 0; m < 18; m++) {
      const mv = MOVE[m];
      let nm = 0;
      for (let to = 0; to < 12; to++) if ((mask >> mv.ep[to]) & 1) nm |= 1 << to;
      sliceMove[i * 18 + m] = MASK_TO_IDX[nm];
    }
  }
  for (let r = 0; r < N_PERM8; r++) {
    const p = unrankPerm(r, 8);
    for (let j = 0; j < 10; j++) {
      const mv = MOVE[P2_MOVES[j]];
      const np = new Array(8);
      for (let to = 0; to < 8; to++) np[to] = p[mv.cp[to]];
      cpMove2[r * 10 + j] = rankPerm(np, 0, 8);
      const ne = new Array(8);
      for (let to = 0; to < 8; to++) ne[to] = p[mv.ep[to]];
      epMove2[r * 10 + j] = rankPerm(ne, 0, 8);
    }
  }
  for (let r = 0; r < 24; r++) {
    const p = unrankPerm(r, 4);
    for (let j = 0; j < 10; j++) {
      const mv = MOVE[P2_MOVES[j]];
      const np = new Array(4);
      for (let to = 0; to < 4; to++) np[to] = p[mv.ep[8 + to] - 8];
      spMove2[r * 10 + j] = rankPerm(np, 0, 4);
    }
  }
  const goalSlice = MASK_TO_IDX[SLICE_GOAL_MASK];
  bfs(prunTS, 18, (i, m) => twistMove[((i / N_SLICE) | 0) * 18 + m] * N_SLICE + sliceMove[(i % N_SLICE) * 18 + m], 0 * N_SLICE + goalSlice);
  bfs(prunFS, 18, (i, m) => flipMove[((i / N_SLICE) | 0) * 18 + m] * N_SLICE + sliceMove[(i % N_SLICE) * 18 + m], 0 * N_SLICE + goalSlice);
  bfs(prunTF, 18, (i, m) => twistMove[((i / N_FLIP) | 0) * 18 + m] * N_FLIP + flipMove[(i % N_FLIP) * 18 + m], 0);
  bfs(prunCS, 10, (i, j) => cpMove2[((i / 24) | 0) * 10 + j] * 24 + spMove2[(i % 24) * 10 + j], 0);
  bfs(prunES, 10, (i, j) => epMove2[((i / 24) | 0) * 10 + j] * 24 + spMove2[(i % 24) * 10 + j], 0);
}
function bfs(d, nm, next, start) {
  d.fill(255);
  d[start] = 0;
  let frontier = [start];
  let depth = 0;
  while (frontier.length) {
    const nf = [];
    for (const i of frontier) for (let m = 0; m < nm; m++) {
      const j = next(i, m);
      if (d[j] === 255) {
        d[j] = depth + 1;
        nf.push(j);
      }
    }
    frontier = nf;
    depth++;
  }
  return d;
}

// ---------------------------------------------------------------------------------------------------------------
// Two-phase search. All limits are node counts.
// ---------------------------------------------------------------------------------------------------------------
let nodes = 0;
let nodeLimit = 0;
let aborted = false;
let maxTotal = 0; // a solution must have at most this many moves
let bestLen = 99;
const bestSol = new Int8Array(40);
const stack = new Int8Array(40);
let startCube = null; // cubie cube the current view starts from

const NEXT_OK = []; // NEXT_OK[lastFace][face]
for (let l = 0; l <= 6; l++) {
  NEXT_OK.push([]);
  for (let f = 0; f < 6; f++) NEXT_OK[l].push(l === 6 ? true : !(f === l || f === l - 3));
}
const IS_G1_MOVE = new Uint8Array(18);
for (const m of P2_MOVES) IS_G1_MOVE[m] = 1;

function phase2(cp, ep, sp, rem, last, base) {
  nodes++;
  if (nodes > nodeLimit) {
    aborted = true;
    return false;
  }
  const h1 = prunCS[cp * 24 + sp];
  const h2 = prunES[ep * 24 + sp];
  const h = h1 > h2 ? h1 : h2;
  if (h > rem) return false;
  if (rem === 0) return true;
  for (let j = 0; j < 10; j++) {
    const m = P2_MOVES[j];
    const face = (m / 3) | 0;
    if (face === last || face === last - 3) continue;
    stack[base] = m;
    if (phase2(cpMove2[cp * 10 + j], epMove2[ep * 10 + j], spMove2[sp * 10 + j], rem - 1, face, base + 1)) return true;
    if (aborted) return false;
  }
  return false;
}

function phase1Leaf(d1) {
  // apply the d1 moves to the start cube, then read phase-2 coordinates
  let c = startCube;
  for (let i = 0; i < d1; i++) c = mul(c, MOVE[stack[i]]);
  const cp = rankPerm(c.cp, 0, 8);
  const ep = rankPerm(c.ep, 0, 8);
  const sp = rankPerm([c.ep[8] - 8, c.ep[9] - 8, c.ep[10] - 8, c.ep[11] - 8], 0, 4);
  const last = d1 === 0 ? 6 : (stack[d1 - 1] / 3) | 0;
  const h1 = prunCS[cp * 24 + sp];
  const h2 = prunES[ep * 24 + sp];
  const lo = h1 > h2 ? h1 : h2;
  const hi = maxTotal - d1;
  for (let d2 = lo; d2 <= hi; d2++) {
    if (phase2(cp, ep, sp, d2, last, d1)) {
      const len = d1 + d2;
      bestLen = len;
      for (let i = 0; i < len; i++) bestSol[i] = stack[i];
      maxTotal = len - 1;
      return true;
    }
    if (aborted) return false;
  }
  return false;
}

function phase1(tw, fl, sl, rem, depth, last) {
  nodes++;
  if (nodes > nodeLimit) {
    aborted = true;
    return;
  }
  const a = prunTS[tw * N_SLICE + sl];
  const b = prunFS[fl * N_SLICE + sl];
  let h = a > b ? a : b;
  if (h > rem) return;
  const c3 = prunTF[tw * N_FLIP + fl];
  if (c3 > rem) return;
  if (rem === 0) {
    if (depth > 0 && IS_G1_MOVE[stack[depth - 1]]) return;
    phase1Leaf(depth);
    return;
  }
  const ok = NEXT_OK[last];
  for (let face = 0; face < 6; face++) {
    if (!ok[face]) continue;
    for (let p = 0; p < 3; p++) {
      const m = face * 3 + p;
      stack[depth] = m;
      phase1(twistMove[tw * 18 + m], flipMove[fl * 18 + m], sliceMove[sl * 18 + m], rem - 1, depth + 1, face);
      if (aborted) return;
      if (rem - 1 < 0) return;
    }
  }
}

// Search one start cube for a solution of at most `limitTotal` moves within `budget` nodes. Returns the moves or null.
function searchView(cube, limitTotal, budget) {
  startCube = cube;
  maxTotal = limitTotal;
  bestLen = 99;
  nodes = 0;
  nodeLimit = budget;
  aborted = false;
  const tw = twistOf(cube.co);
  const fl = flipOf(cube.eo);
  const sl = MASK_TO_IDX[maskOf(cube.ep)];
  for (let d1 = 0; d1 <= maxTotal && !aborted; d1++) {
    phase1(tw, fl, sl, d1, 0, 6);
  }
  return bestLen <= limitTotal ? Array.from(bestSol.subarray(0, bestLen)) : null;
}

// ---------------------------------------------------------------------------------------------------------------
// Views: cube rotated 0, 1 or 2 times, and its inverse. A solution found for a view maps back to the original cube.
// ---------------------------------------------------------------------------------------------------------------
const invMove = (m) => ((m / 3) | 0) * 3 + (2 - (m % 3));
function buildViews(facelets) {
  const views = [];
  let s = facelets;
  const rotFaceInv = ROT.faceMap.map((_, i) => ROT.faceMap.indexOf(i));
  for (let r = 0; r < 3; r++) {
    const cube = fromFacelets(s);
    // a move m (face f) in the rotated frame is the move on face rotFaceInv^r[f] of the original cube
    const back = (m) => {
      let f = (m / 3) | 0;
      for (let k = 0; k < r; k++) f = rotFaceInv[f];
      return f * 3 + (m % 3);
    };
    views.push({ cube, toOriginal: (sol) => sol.map(back) });
    views.push({ cube: inverse(cube), toOriginal: (sol) => sol.map(back).reverse().map(invMove) });
    s = rotateFacelets(s);
  }
  return views;
}

function isSolution(cube, sol) {
  let c = cube;
  for (const m of sol) c = mul(c, MOVE[m]);
  return c.cp.every((v, i) => v === i) && c.co.every((v) => v === 0) && c.ep.every((v, i) => v === i) && c.eo.every((v) => v === 0);
}

function parity(p) {
  let odd = 0;
  for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) if (p[i] > p[j]) odd ^= 1;
  return odd;
}
function isSolvable(c, facelets) {
  const perm = (a) => a.every((v) => v >= 0) && new Set(a).size === a.length;
  if (!perm(c.cp) || !perm(c.ep)) return false;
  try {
    if (toFacelets(c) !== facelets) return false;
  } catch {
    return false;
  }
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  return sum(c.co) % 3 === 0 && sum(c.eo) % 2 === 0 && parity(c.cp) === parity(c.ep);
}

// The search is counted in nodes (never in seconds), so every execution takes the same path and writes the same bytes.
// First a quick two-phase solution, then 'level-greedy' passes: every view tries phase-1 depth d1 before any view tries
// d1 + 1, each time asking for a solution one move shorter than the best so far.
export function solve(facelets, budget) {
  const orig = fromFacelets(facelets);
  if (!isSolvable(orig, facelets)) return null; // not a reachable cube: leave the answer empty
  const views = buildViews(facelets);
  let best = null;
  const accept = (sol, view) => {
    if (sol === null) return;
    const back = view.toOriginal(sol);
    if (isSolution(orig, back) && (best === null || back.length < best.length)) best = back;
  };
  for (const v of views) {
    accept(searchView(v.cube, 28, 400000), v);
    if (best !== null) break;
  }
  if (best === null) return null;
  let bound = best.length - 1;
  nodes = 0;
  nodeLimit = budget;
  aborted = false;
  const tw = views.map((v) => twistOf(v.cube.co));
  const fl = views.map((v) => flipOf(v.cube.eo));
  const sl = views.map((v) => MASK_TO_IDX[maskOf(v.cube.ep)]);
  for (let d1 = 0; d1 <= 14 && !aborted && d1 <= bound; d1++) {
    for (let vi = 0; vi < views.length && !aborted; vi++) {
      startCube = views[vi].cube;
      maxTotal = bound;
      bestLen = 99;
      phase1(tw[vi], fl[vi], sl[vi], d1, 0, 6);
      if (bestLen <= bound) {
        const back = views[vi].toOriginal(Array.from(bestSol.subarray(0, bestLen)));
        if (isSolution(orig, back)) {
          best = back;
          bound = back.length - 1;
        }
      }
    }
  }
  return best;
}

const MOVE_NAMES = [];
for (let m = 0; m < 18; m++) MOVE_NAMES.push(FACES[(m / 3) | 0] + ['', '2', "'"][m % 3]);

export function run(inDir, outDir) {
  buildTables();
  const ids = readdirSync(inDir).sort();
  let pool = TOTAL_NODES;
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    let facelets = '';
    try {
      facelets = readFileSync(join(inDir, id, 'cube.txt'), 'utf8').trim();
    } catch {
      facelets = ''; // unreadable input: the answer stays empty and the other cubes still run
    }
    const budget = Math.floor(pool / (ids.length - i));
    nodes = 0;
    const sol = solve(facelets, budget);
    pool -= Math.min(budget, nodes);
    mkdirSync(join(outDir, id), { recursive: true });
    writeFileSync(join(outDir, id, 'solution.txt'), (sol === null ? '' : sol.map((m) => MOVE_NAMES[m]).join(' ')) + '\n');
  }
}
const TOTAL_NODES = 520000000;
export { buildTables, fromFacelets, toFacelets, MOVE, FACES, identity, mul };

if (process.argv[1] && /main\.ts$/.test(process.argv[1].replace(/\\/g, '/'))) {
  run(process.env.MAKEFUN_INPUT_DIR ?? '/input', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
}
