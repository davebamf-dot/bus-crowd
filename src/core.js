// ===================== CORE: rules, solver, generator, levels =====================
// Pure logic, no DOM. Loaded by the game and by the Node test script.
// Geometry: the car park is w x h units. Each bus is a rectangle with a centre (x, y), one of
// 8 headings (0 = up, then clockwise in 45 degree steps) and a length of 2, 3 or 4 units.
// A bus can leave when the strip it sweeps through on its way out touches no other bus that is
// still there. Buses never move except to leave, so "who blocks whom" is worked out once.
'use strict';
const COLOUR_KEYS = 'RBGYPOKC';
const S2 = Math.SQRT1_2;
const DV = [[0, -1], [S2, -S2], [1, 0], [S2, S2], [0, 1], [-S2, S2], [-1, 0], [-S2, -S2]];
const CAP_BY_LEN = { 2: 12, 3: 18, 4: 30 };
const BUS_W = 0.78, BUS_GAP = 0.14;

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashStr(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
const rint = (rng, a, b) => a + Math.floor(rng() * (b - a + 1));
const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
function shuffleArr(rng, a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// ---------- Oriented rectangles ----------
function makeBox(x, y, d, len, w) { const [ux, uy] = DV[d]; return { x, y, ux, uy, hl: len / 2, hw: w / 2 }; }
const busBox = (x, y, d, len) => makeBox(x, y, d, len - BUS_GAP, BUS_W);
// The strip a bus sweeps through when it drives `dist` forward (includes its own body).
function sweepBox(b, dist) { return { x: b.x + b.ux * dist / 2, y: b.y + b.uy * dist / 2, ux: b.ux, uy: b.uy, hl: b.hl + dist / 2, hw: b.hw }; }
const moveBox = (b, t) => ({ x: b.x + b.ux * t, y: b.y + b.uy * t, ux: b.ux, uy: b.uy, hl: b.hl, hw: b.hw });
function boxesOverlap(a, b, m) {
  m = m || 0;
  const dx = b.x - a.x, dy = b.y - a.y;
  const ax = [a.ux, a.uy, -a.uy, a.ux, b.ux, b.uy, -b.uy, b.ux];
  for (let i = 0; i < 8; i += 2) {
    const nx = ax[i], ny = ax[i + 1];
    const ra = a.hl * Math.abs(a.ux * nx + a.uy * ny) + a.hw * Math.abs(-a.uy * nx + a.ux * ny);
    const rb = b.hl * Math.abs(b.ux * nx + b.uy * ny) + b.hw * Math.abs(-b.uy * nx + b.ux * ny);
    if (Math.abs(dx * nx + dy * ny) > ra + rb + m) return false;
  }
  return true;
}
function boxCorners(b) {
  const out = [];
  for (const [s, t] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) out.push([b.x + b.ux * b.hl * s - b.uy * b.hw * t, b.y + b.uy * b.hl * s + b.ux * b.hw * t]);
  return out;
}
const boxInside = (b, w, h) => boxCorners(b).every(([x, y]) => x >= -0.02 && y >= -0.02 && x <= w + 0.02 && y <= h + 0.02);
// How far a bus can drive before touching `o` (Infinity if never).
function contactDist(b, o, far) {
  if (!boxesOverlap(sweepBox(b, far), o, 0)) return Infinity;
  let lo = 0, hi = far;
  for (let i = 0; i < 22; i++) { const mid = (lo + hi) / 2; if (boxesOverlap(sweepBox(b, mid), o, 0)) hi = mid; else lo = mid; }
  return lo;
}

// ---------- Hand-made level parser (ASCII maps) ----------
// map: rows of chars, '.' empty, '#' barrier (cone), letters = bus ids (straight or diagonal runs of 2-4 cells).
// buses: id -> colour letter + heading + optional flags (? mystery, L1 lock tag, K1 key tag, F3 frozen).
// Headings use the numeric keypad: 8 up, 9 up-right, 6 right, 3 down-right, 2 down, 1 down-left, 4 left, 7 up-left
// (^ > v < also work).
const HEADING = { '8': 0, '^': 0, '9': 1, '6': 2, '>': 2, '3': 3, '2': 4, 'v': 4, '1': 5, '4': 6, '<': 6, '7': 7 };
function parseHand(def) {
  const rows = def.map, h = rows.length, w = rows[0].length;
  const cells = {}, barriers = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const ch = rows[y][x];
    if (ch === '.') continue;
    if (ch === '#') { barriers.push([x + 0.5, y + 0.5]); continue; }
    (cells[ch] = cells[ch] || []).push([x, y]);
  }
  const buses = [];
  for (const id of Object.keys(def.buses)) {
    const spec = def.buses[id];
    const c = COLOUR_KEYS.indexOf(spec[0]), d = HEADING[spec[1]], cs = cells[id];
    if (!cs || c < 0 || d === undefined) throw new Error('Bad bus ' + id);
    const sx = Math.sign(Math.round(DV[d][0] * 2)), sy = Math.sign(Math.round(DV[d][1] * 2));
    let front = cs[0];
    for (const p of cs) if (p[0] * sx + p[1] * sy > front[0] * sx + front[1] * sy) front = p;
    const want = []; for (let i = 0; i < cs.length; i++) want.push((front[0] - sx * i) + ',' + (front[1] - sy * i));
    if (want.sort().join() !== cs.map(p => p[0] + ',' + p[1]).sort().join() || !CAP_BY_LEN[cs.length]) throw new Error('Bus ' + id + ' must be a straight run of 2-4 cells along its heading');
    const b = { x: cs.reduce((s, p) => s + p[0] + 0.5, 0) / cs.length, y: cs.reduce((s, p) => s + p[1] + 0.5, 0) / cs.length, d, len: cs.length, c };
    const rest = spec.slice(2); let m;
    if (rest.includes('?')) b.mystery = true;
    if ((m = /L(\d)/.exec(rest))) b.lock = +m[1];
    if ((m = /K(\d)/.exec(rest))) b.key = +m[1];
    if ((m = /F(\d+)/.exec(rest))) b.frozen = +m[1];
    buses.push(b);
  }
  return {
    w, h, bays: 4, window: def.window || 16, buses, barriers, tunnels: def.tunnels || [],
    queue: [...def.queue.replace(/\s/g, '')].flatMap(ch => { const c = COLOUR_KEYS.indexOf(ch); return [c, c, c]; }),
    hidden: [], moveLimit: def.moveLimit || 0, tip: def.tip || null, hints: !!def.hints,
  };
}

// ---------- Compile a level into a fast static structure ----------
function compile(lv) {
  const { w, h } = lv, far = w + h + 6;
  const walls = lv.barriers.map(([x, y]) => makeBox(x, y, 0, 0.7, 0.7));
  const buses = [];
  const mk = (b, tunnel, ti) => ({
    id: buses.length, x: b.x, y: b.y, d: b.d, len: b.len, c: b.c, cap: CAP_BY_LEN[b.len], box: busBox(b.x, b.y, b.d, b.len),
    mystery: !!b.mystery, lock: b.lock || 0, key: b.key || 0, frozen: b.frozen || 0, tunnel, ti,
  });
  for (const b of lv.buses) buses.push(mk(b, -1, 0));
  const tunnels = [];
  (lv.tunnels || []).forEach((t, tIdx) => {
    walls.push(makeBox(t.x, t.y, 0, 0.96, 0.96));
    const [ux, uy] = DV[t.d], ids = [];
    t.buses.forEach((tb, k) => {
      ids.push(buses.length);
      buses.push(mk({ x: t.x + ux * (0.5 + tb.len / 2), y: t.y + uy * (0.5 + tb.len / 2), d: t.d, len: tb.len, c: tb.c }, tIdx, k));
    });
    tunnels.push({ x: t.x, y: t.y, d: t.d, ids });
  });
  const keyOf = {};
  for (const b of buses) if (b.key) keyOf[b.key] = b.id;
  const problems = [];
  for (const b of buses) {
    b.path = sweepBox(b.box, far);
    b.blockers = []; b.spawnBlk = []; b.nbrs = [];
    for (const o of buses) {
      if (o === b || (o.tunnel >= 0 && o.tunnel === b.tunnel)) continue;
      if (boxesOverlap(b.path, o.box, 0.01)) b.blockers.push(o.id);
      if (boxesOverlap(b.box, o.box, 0.35)) b.nbrs.push(o.id);
      if (b.tunnel >= 0 && o.tunnel < 0 && boxesOverlap(b.box, o.box, 0.01)) b.spawnBlk.push(o.id);
      if (b.tunnel < 0 && o.tunnel < 0 && o.id > b.id && boxesOverlap(b.box, o.box, 0)) problems.push('buses ' + b.id + ' and ' + o.id + ' overlap');
    }
    if (walls.some(wb => boxesOverlap(b.path, wb, 0.01))) problems.push('bus ' + b.id + ' can never get past a barrier or tunnel');
    if (!boxInside(b.box, w, h)) problems.push('bus ' + b.id + ' is outside the car park');
  }
  const hid = new Array(lv.queue.length).fill(false); for (const i of lv.hidden || []) hid[i] = true;
  const S = { w, h, far, walls, buses, n: buses.length, tunnels, keyOf, queue: lv.queue.slice(), hid, bays: lv.bays, K: lv.window || 30, problems };
  prepQueue(S);
  return S;
}
// Per-colour prefix counts, so "how many of colour c are on the loop" is one subtraction.
function prepQueue(S) {
  const Q = S.queue, n = Q.length;
  S.pre = []; S.occ = [];
  for (let c = 0; c < 8; c++) { S.pre.push(new Int32Array(n + 1)); S.occ.push([]); }
  for (let i = 0; i < n; i++) { for (let c = 0; c < 8; c++) S.pre[c][i + 1] = S.pre[c][i]; S.pre[Q[i]][i + 1]++; S.occ[Q[i]].push(i); }
}
// Passengers on the loop are the first K who have not boarded yet; the rest wait their turn to join.
const onLoop = (S, st, c) => S.pre[c][st.tail] - st.m[c];

// ---------- State ----------
function initState(S, bays) {
  return { rem: new Uint8Array(S.n), lo: 0, hi: 0, exits: 0, qi: 0, m: new Uint16Array(8), tail: Math.min(S.K, S.queue.length), bays: new Array(bays || S.bays).fill(null) };
}
function cloneState(st) {
  return { rem: st.rem.slice(), lo: st.lo, hi: st.hi, exits: st.exits, qi: st.qi, m: st.m.slice(), tail: st.tail, bays: st.bays.map(b => b ? { ...b } : null) };
}
// Tunnel buses appear one at a time, once the space in front of the tunnel is clear.
function isPresent(S, st, id) {
  if (st.rem[id]) return false;
  const b = S.buses[id];
  if (b.tunnel < 0) return true;
  for (const j of S.tunnels[b.tunnel].ids) { if (j === id) break; if (!st.rem[j]) return false; }
  for (const j of b.spawnBlk) if (!st.rem[j]) return false;
  return true;
}
// null if the bus can drive out, otherwise why not.
function blockReason(S, st, id) {
  const b = S.buses[id];
  if (!isPresent(S, st, id)) return 'absent';
  if (b.lock && !st.rem[S.keyOf[b.lock]]) return 'locked';
  if (b.frozen && st.exits < b.frozen) return 'frozen';
  for (const j of b.blockers) if (isPresent(S, st, j)) return 'blocked';
  return null;
}
const freeBay = st => st.bays.indexOf(null);
function legalMoves(S, st) {
  if (freeBay(st) < 0) return [];
  const out = [];
  for (const b of S.buses) if (!st.rem[b.id] && blockReason(S, st, b.id) === null) out.push(b.id);
  return out;
}
function applyMove(S, st, id, ev) {
  st.rem[id] = 1;
  if (id < 30) st.lo |= (1 << id); else st.hi |= (1 << (id - 30));
  st.exits++;
  const s = freeBay(st), b = S.buses[id];
  st.bays[s] = { id, c: b.c, cap: b.cap, fill: 0 };
  if (ev) ev.push({ t: 'arrive', id, slot: s });
  boardAll(S, st, ev);
  return s;
}
// Anyone on the loop whose colour matches a bus in a bay gets on (fullest bus first). Each time someone
// boards, the next waiting passenger steps onto the loop. Within a colour, the earliest in line goes first.
function boardAll(S, st, ev) {
  const Q = S.queue;
  if (!Q.length) return;
  for (;;) {
    let best = -1, br = 1e9;
    for (let s = 0; s < st.bays.length; s++) {
      const b = st.bays[s];
      if (b && b.fill < b.cap && b.cap - b.fill < br && onLoop(S, st, b.c) > 0) { br = b.cap - b.fill; best = s; }
    }
    if (best < 0) break;
    const b = st.bays[best], qi = S.occ[b.c][st.m[b.c]];
    st.m[b.c]++; b.fill++; st.qi++;
    let enter = -1;
    if (st.tail < Q.length) { enter = st.tail; st.tail++; }
    if (ev) ev.push({ t: 'board', slot: best, id: b.id, qi, c: b.c, enter });
    if (b.fill === b.cap) { st.bays[best] = null; if (ev) ev.push({ t: 'depart', slot: best, id: b.id }); }
  }
}
const isWin = (S, st) => st.exits === S.n && st.qi === S.queue.length;
function stateKey(st) {
  const arr = [];
  for (const b of st.bays) if (b) arr.push(b.c * 10000 + b.cap * 100 + b.fill);
  arr.sort((a, b) => a - b);
  return st.lo + ',' + st.hi + ',' + st.m.join('.') + '|' + arr.join(',') + '|' + st.bays.length;
}
// ---------- Solver (memoised DFS with colour-aware move ordering) ----------
const OUT_OF_BUDGET = { budget: true };
function makeSolver(S, budget) {
  const memo = new Map(), next = new Map(); let nodes = 0;
  const dist = new Array(8);
  function order(st, moves) {
    const n = S.queue.length;
    for (let c = 0; c < 8; c++) {
      const on = onLoop(S, st, c), seen = S.pre[c][st.tail];
      dist[c] = on > 0 ? -on : seen < S.pre[c][n] ? S.occ[c][seen] - st.tail + 1 : 1e6;
    }
    const sc = id => dist[S.buses[id].c];
    return moves.sort((a, b) => sc(a) - sc(b) || S.buses[b].cap - S.buses[a].cap);
  }
  function dfs(st) {
    if (st.exits === S.n) return st.qi === S.queue.length;
    const k = stateKey(st);
    const m = memo.get(k);
    if (m !== undefined) return m;
    if (++nodes > budget) throw OUT_OF_BUDGET;
    for (const id of order(st, legalMoves(S, st))) {
      const s2 = cloneState(st); applyMove(S, s2, id, null);
      if (dfs(s2)) { memo.set(k, true); next.set(k, id); return true; }
    }
    memo.set(k, false); return false;
  }
  return {
    // true, false, or null when the search budget ran out
    solvable(st) { nodes = 0; try { return dfs(st); } catch (e) { if (e === OUT_OF_BUDGET) return null; throw e; } },
    firstMove(st) { return this.solvable(st) === true ? (next.has(stateKey(st)) ? next.get(stateKey(st)) : -1) : null; },
    get memoSize() { return memo.size; },
  };
}
// Smallest number of bays that still allows a solution (proven unsolvable below it).
function minBaysNeeded(S, maxBays, budget) {
  for (let b = 1; b <= maxBays; b++) {
    const r = makeSolver(S, budget).solvable(initState(S, b));
    if (r !== false) return b;
  }
  return maxBays + 1;
}
// Share of casual playthroughs that jam (70% pick a bus matching the front passenger when one is free).
function jamRate(S, bays, rng, runs) {
  let jams = 0;
  for (let r = 0; r < runs; r++) {
    const st = initState(S, bays);
    while (st.exits < S.n) {
      const mv = legalMoves(S, st);
      if (!mv.length) { jams++; break; }
      const match = mv.filter(i => onLoop(S, st, S.buses[i].c) > 0);
      applyMove(S, st, match.length && rng() < 0.7 ? pick(rng, match) : pick(rng, mv), null);
    }
  }
  return jams / runs;
}
// Every sequence of up to `depth` opening moves must leave the level solvable.
function earlySafe(S, solver, depth) {
  const seen = new Set();
  function rec(st, d) {
    const k = stateKey(st);
    if (seen.has(k)) return true; seen.add(k);
    if (solver.solvable(st) !== true) return false;
    if (d === 0 || st.exits === S.n) return true;
    for (const id of legalMoves(S, st)) { const s2 = cloneState(st); applyMove(S, s2, id, null); if (!rec(s2, d - 1)) return false; }
    return true;
  }
  return rec(initState(S), depth);
}
function classify(m) {
  const slack = m.bays - m.minBays;
  if ((slack <= 0 && m.jamRate >= 0.5) || (slack <= 1 && m.jamRate >= 0.85)) return 'super';
  if (slack <= 1 && m.jamRate >= 0.3) return 'hard';
  return 'normal';
}
function analyseLevel(lv, rng, opts) {
  const S = compile(lv);
  if (S.problems.length) return { ok: false, why: 'geometry: ' + S.problems[0] };
  const seats = new Array(8).fill(0), pas = new Array(8).fill(0);
  for (const b of S.buses) seats[b.c] += b.cap;
  for (const c of S.queue) pas[c]++;
  for (let c = 0; c < 8; c++) if (seats[c] !== pas[c]) return { ok: false, why: 'counts' };
  const solver = makeSolver(S, (opts && opts.budget) || 60000);
  const r = solver.solvable(initState(S));
  if (r !== true) return { ok: false, why: r === null ? 'budget' : 'unsolvable' };
  // Measure difficulty first (cheap), and only run the costly opening-moves check on levels worth keeping.
  const m = {
    minMoves: S.n, bays: lv.bays,
    minBays: minBaysNeeded(S, lv.bays, 25000),
    jamRate: jamRate(S, lv.bays, rng, 40),
    colours: new Set(S.queue).size,
  };
  m.tier = classify(m);
  if (opts && opts.want && m.tier !== opts.want) return { ok: false, why: 'tier', metrics: m, S, solver };
  if (!earlySafe(S, solver, 3)) return { ok: false, why: 'early' };
  return { ok: true, metrics: m };
}

// ---------- Generator ----------
function levelParams(L, tier, rng, relax) {
  const P = { w: 6, h: 7, colours: 3, buses: 8, sizes: [2], bays: 5, barriers: 0, mystery: 0, locks: 0, frozen: 0, tunnels: 0,
    mysteryPass: 0, moveLimit: false, winF: 1.3, mixK: 2, k0: 2, rampEvery: 3, friendly: 0.6, run: 8, chain: 1.5, follow: 0.6, diag: 0.25, pack: 0.6 };
  if (L <= 20) {
    const t = Math.max(0, (L - 11) / 9);
    P.colours = L < 15 ? 3 : 4; P.buses = 8 + Math.round(t * 4); P.winF = 1.3; P.sizes = [rng() < 0.5 ? 2 : 3];
    P.mixK = 2 + (rng() < t ? 1 : 0);
  } else if (L <= 50) {
    const t = (L - 21) / 29;
    P.w = 7; P.h = 8; P.colours = L < 36 ? 4 : 5; P.buses = 12 + Math.round(t * 6); P.sizes = [2, 2, 3, 3, 4];
    P.barriers = rint(rng, 1, 3); P.mystery = L >= 26 ? rint(rng, 1, 3) : 0; P.mixK = 3; P.winF = 1.15; P.friendly = 0.45; P.chain = 2;
  } else if (L <= 100) {
    const t = (L - 51) / 49;
    P.w = L < 76 ? 7 : 8; P.h = 9; P.colours = L < 76 ? 5 : 6; P.buses = 16 + Math.round(t * 6); P.sizes = [2, 2, 3, 3, 4];
    P.barriers = rint(rng, 1, 3); P.mystery = rint(rng, 0, 2); P.locks = rint(rng, 1, 2); P.frozen = L >= 56 ? rint(rng, 1, 2) : 0;
    P.tunnels = L >= 61 && rng() < 0.6 ? 1 : 0; P.mixK = 3; P.winF = 1.0; P.friendly = 0.35; P.chain = 2.5;
  } else {
    const t = Math.min(1, (L - 101) / 150);
    P.w = 8; P.h = 10; P.colours = Math.min(8, 6 + Math.round(t * 2)); P.buses = 20 + Math.round(t * 6); P.sizes = [2, 2, 3, 3, 4];
    P.barriers = rint(rng, 2, 4); P.mystery = rint(rng, 1, 3); P.locks = rint(rng, 1, 3); P.frozen = rint(rng, 1, 2);
    P.tunnels = rng() < 0.7 ? 1 : 0; P.mysteryPass = rint(rng, 9, 24); P.moveLimit = L % 2 === 1; P.winF = 0.9;
    P.mixK = 3; P.friendly = 0.3; P.chain = 3;
  }
  P.bays = 4;
  if (tier !== 'normal') P.rampEvery = 4;
  if (tier === 'hard') P.winF *= 0.62;
  if (tier === 'super') P.winF *= 0.35;
  if (tier === 'normal' && L > 50) { P.winF *= 1.25; P.mixK = Math.min(P.mixK, 2 + (L % 2)); }
  if (tier === 'hard') { P.mixK = P.bays - 1; P.friendly *= 0.6; P.buses += 2; P.distinct = true; P.colours = Math.max(P.colours, P.bays - 1); }
  if (tier === 'super') { P.mixK = P.bays; P.friendly *= 0.3; P.buses += 3; P.distinct = true; P.colours = Math.max(P.colours, P.bays); }
  if (relax) {
    P.winF *= 1 + 0.15 * relax;
    if (tier === 'normal') { P.mixK = Math.max(2, P.mixK - relax); P.friendly = Math.min(0.9, P.friendly + 0.15 * relax); }
    else { P.rampEvery += relax; P.buses -= relax; }
  }
  P.colours = Math.max(2, Math.min(P.colours, Math.floor(P.buses / 2)));
  // How many passengers walk the loop at once, scaled to the average bus size.
  P.window = Math.max(6, Math.round(P.winF * P.sizes.reduce((a, l) => a + CAP_BY_LEN[l], 0) / P.sizes.length));
  if (L > 20) P.diag = Math.min(0.4, 0.3 + (L - 20) / 400);
  // A busy car park: half again as many buses, packed tightly.
  P.buses = Math.round(P.buses * 1.5);
  const avg = P.sizes.reduce((a, b) => a + b, 0) / P.sizes.length;
  while (P.w * P.h * 0.82 < P.buses * avg) {
    if (P.h < 12 && P.h <= P.w + 3) P.h++; else if (P.w < 9) P.w++; else { P.buses--; }
  }
  return P;
}

function buildCandidate(P, rng) {
  const { w, h } = P, far = w + h + 6;
  const walls = [], noPath = [], lanes = [];
  const barriers = [], tunnels = [];
  // Tunnels sit on the outer edge facing inwards; their lane is kept free of barriers and other tunnels.
  for (let t = 0; t < P.tunnels; t++) {
    for (let a = 0; a < 60; a++) {
      const d = pick(rng, [0, 2, 4, 6]);
      let x, y;
      if (d === 2) { x = 0.5; y = rint(rng, 1, h - 2) + 0.5; } else if (d === 6) { x = w - 0.5; y = rint(rng, 1, h - 2) + 0.5; }
      else if (d === 4) { y = 0.5; x = rint(rng, 1, w - 2) + 0.5; } else { y = h - 0.5; x = rint(rng, 1, w - 2) + 0.5; }
      const count = rint(rng, 2, 3), tb = [];
      const sz = P.sizes.filter(s => s <= 3);
      for (let k = 0; k < count; k++) tb.push({ len: sz.length ? pick(rng, sz) : 2, c: -1 });
      const maxLen = Math.max(...tb.map(b => b.len));
      const [ux, uy] = DV[d];
      const spawn = busBox(x + ux * (0.5 + maxLen / 2), y + uy * (0.5 + maxLen / 2), d, maxLen);
      const lane = sweepBox(spawn, far), tbox = makeBox(x, y, 0, 0.96, 0.96);
      if (lanes.some(l => boxesOverlap(l, lane, 0.05) || boxesOverlap(l, tbox, 0.05))) continue;
      walls.push(tbox); noPath.push(spawn); lanes.push(lane);
      tunnels.push({ x, y, d, buses: tb });
      break;
    }
  }
  for (let k = 0; k < P.barriers; k++) {
    for (let a = 0; a < 40; a++) {
      const x = rint(rng, 0, w - 1) + 0.5, y = rint(rng, 0, h - 1) + 0.5, bb = makeBox(x, y, 0, 0.7, 0.7);
      if (walls.some(o => boxesOverlap(o, bb, 0.3)) || lanes.some(l => boxesOverlap(l, bb, 0.05))) continue;
      walls.push(bb); barriers.push([x, y]); break;
    }
  }
  // Reverse construction: each new bus needs a clear path past the buses already placed,
  // so the reverse of the placement order is always a valid way to empty the car park.
  const placed = [];
  const nTunnelBuses = tunnels.reduce((s, t) => s + t.buses.length, 0);
  const target = P.buses - nTunnelBuses;
  let fails = 0;
  while (placed.length < target && fails < 500) {
    let best = null, bestS = -1;
    for (let k = 0; k < 70; k++) {
      const len = pick(rng, P.sizes);
      const d = rng() < P.diag ? pick(rng, [1, 3, 5, 7]) : pick(rng, [0, 2, 4, 6]);
      const x = rint(rng, 1, w * 2 - 1) / 2, y = rint(rng, 1, h * 2 - 1) / 2;
      const box = busBox(x, y, d, len);
      if (!boxInside(box, w, h)) continue;
      if (walls.some(o => boxesOverlap(o, box, 0.04)) || placed.some(p => boxesOverlap(p.box, box, 0.05))) continue;
      const path = sweepBox(box, far);
      if (walls.some(o => boxesOverlap(path, o, 0.02)) || noPath.some(o => boxesOverlap(path, o, 0.02)) || placed.some(p => boxesOverlap(path, p.box, 0.02))) continue;
      let s = rng(), near = 0;
      for (const p of placed) {
        if (boxesOverlap(p.path, box, 0.01)) s += P.chain;
        if (near < 4 && boxesOverlap(p.box, box, 0.45)) { near++; s += P.pack; }
      }
      if (s > bestS) { bestS = s; best = { x, y, d, len, box, path }; }
    }
    if (!best) { fails++; continue; }
    placed.push(best);
  }
  if (placed.length < Math.max(4, Math.floor(target * 0.8))) return null;
  const buses = placed.map(p => ({ x: p.x, y: p.y, d: p.d, len: p.len, c: 0 }));
  const exitIdx = i => placed.length - 1 - i; // position in the construction exit order
  // Locks: the key bus always leaves earlier in the construction order.
  let tag = 1;
  for (let l = 0; l < P.locks; l++) {
    for (let a = 0; a < 30; a++) {
      const li = rint(rng, 0, placed.length - 1);
      if (exitIdx(li) < 2 || buses[li].lock || buses[li].key || buses[li].frozen) continue;
      const cands = [];
      for (let i = 0; i < placed.length; i++) if (i !== li && exitIdx(i) < exitIdx(li) && !buses[i].lock && !buses[i].key && !buses[i].frozen) cands.push(i);
      if (!cands.length) continue;
      const ki = pick(rng, cands);
      buses[li].lock = tag; buses[ki].key = tag; tag++; break;
    }
  }
  for (let f = 0; f < P.frozen; f++) {
    for (let a = 0; a < 30; a++) {
      const li = rint(rng, 0, placed.length - 1);
      if (exitIdx(li) < 3 || buses[li].lock || buses[li].key || buses[li].frozen) continue;
      buses[li].frozen = rint(rng, 2, Math.min(exitIdx(li), 6)); break;
    }
  }
  for (let m = 0; m < P.mystery; m++) {
    const li = rint(rng, 0, placed.length - 1);
    if (!buses[li].lock && !buses[li].key) buses[li].mystery = true;
  }
  const lv = { w, h, bays: P.bays, window: P.window, buses, barriers, tunnels, queue: [], hidden: [], moveLimit: 0 };
  // Forward simulation of the car park alone to get an exit order (includes tunnel buses).
  const S0 = compile(lv);
  const rank = new Array(S0.n);
  for (let i = 0; i < placed.length; i++) rank[i] = exitIdx(i);
  for (let i = placed.length; i < S0.n; i++) rank[i] = rng() * placed.length;
  const st = initState(S0, S0.n + 1), order = [];
  while (st.exits < S0.n) {
    const mv = legalMoves(S0, st);
    if (!mv.length) return null;
    let id;
    if (rng() < P.follow) { id = mv[0]; for (const m of mv) if (rank[m] < rank[id]) id = m; } else id = pick(rng, mv);
    order.push(id); applyMove(S0, st, id, null);
  }
  // Colours are assigned along the exit order. Harder tiers keep neighbouring buses in the order distinct,
  // which forces the player to hold several colours in the bays at once.
  const n = S0.n;
  const C = Math.max(2, Math.min(P.colours, Math.floor(n / 2)));
  const pal = shuffleArr(rng, [0, 1, 2, 3, 4, 5, 6, 7]).slice(0, C);
  const left = new Array(C).fill(0);
  for (let i = 0; i < n; i++) left[i % C]++;
  const colOf = new Array(n), recent = [];
  for (const id of order) {
    const avoid = P.distinct ? Math.min(C - 1, P.mixK - 1) : 0;
    const near = avoid ? recent.slice(-avoid) : [];
    let opts = [];
    if (avoid) for (let c = 0; c < C; c++) if (left[c] > 0 && !near.includes(c)) opts.push(c);
    if (!opts.length) for (let c = 0; c < C; c++) if (left[c] > 0) opts.push(c);
    // weight by how many of that colour are still to place, keeps colours balanced
    let tot = 0; for (const c of opts) tot += left[c];
    let r = rng() * tot, ch = opts[0];
    for (const c of opts) { r -= left[c]; if (r < 0) { ch = c; break; } }
    left[ch]--; colOf[id] = pal[ch]; recent.push(ch);
  }
  for (let i = 0; i < placed.length; i++) buses[i].c = colOf[i];
  let ci = placed.length;
  for (const t of tunnels) for (const b of t.buses) b.c = colOf[ci++];
  for (const b of S0.buses) b.c = colOf[b.id];
  // Queue: passengers drawn from a sliding window of `k` buses following that exit order.
  const Q = [], active = []; let idx = 0, entered = 0;
  while (idx < order.length || active.length) {
    const kNow = Math.min(P.mixK, P.k0 + Math.floor(entered / P.rampEvery));
    while (active.length < kNow && idx < order.length) { const b = S0.buses[order[idx++]]; active.push({ c: b.c, rem: b.cap }); entered++; }
    const ai = rng() < P.friendly ? 0 : Math.floor(rng() * active.length);
    const a = active[ai]; const run = Math.min(a.rem, rint(rng, 1, P.run));
    for (let r = 0; r < run; r++) Q.push(a.c);
    a.rem -= run;
    if (a.rem === 0) active.splice(ai, 1);
  }
  lv.queue = Q;
  if (P.mysteryPass) {
    const hid = new Set();
    for (let k = 0; k < P.mysteryPass * 3 && hid.size < P.mysteryPass; k++) hid.add(rint(rng, 5, Q.length - 1));
    lv.hidden = [...hid].sort((a, b) => a - b);
  }
  if (P.moveLimit) lv.moveLimit = S0.n + Math.max(3, Math.ceil(S0.n * 0.15));
  return lv;
}

const TIER_RANK = { normal: 0, hard: 1, super: 2 };
function tierFor(L) { return L % 25 === 0 ? 'super' : L % 10 === 0 ? 'hard' : 'normal'; }
function generateLevel(L, opts) {
  opts = opts || {};
  const target = opts.tier || tierFor(L);
  const base = opts.seed != null ? opts.seed : hashStr('bus-crowd:' + L);
  const spare = [];
  const tries = target === 'normal' ? 30 : 45;
  for (let attempt = 0; attempt < tries; attempt++) {
    const relax = Math.floor(attempt / (tries / 3));
    const rng = mulberry32((base + Math.imul(attempt, 2654435761)) >>> 0);
    const P = levelParams(L, target, rng, relax);
    const lv = buildCandidate(P, rng);
    if (!lv) continue;
    const an = analyseLevel(lv, rng, { want: target });
    lv.number = L; lv.target = target;
    if (an.ok) { lv.metrics = an.metrics; lv.tier = target; return lv; }
    if (an.why === 'tier' && spare.length < 6) spare.push({ lv, an, d: Math.abs(TIER_RANK[an.metrics.tier] - TIER_RANK[target]) });
  }
  // Nothing hit the target: use the closest safe level and label it with the difficulty it actually has.
  spare.sort((a, b) => a.d - b.d);
  for (const { lv, an } of spare) if (earlySafe(an.S, an.solver, 3)) { lv.metrics = an.metrics; lv.tier = an.metrics.tier; return lv; }
  // Still nothing: step down one difficulty and try again (its badge will say so).
  if (target !== 'normal') { const lv = generateLevel(L, { seed: (base ^ 0x5bd1e995) >>> 0, tier: target === 'super' ? 'hard' : 'normal' }); lv.target = target; return lv; }
  // Last resort: a gentle level built with simple settings (always found quickly).
  for (let a = 0; a < 500; a++) {
    const rng = mulberry32((base ^ 0x9e3779b9) + a);
    const P = levelParams(Math.min(L, 15), 'normal', rng, 2);
    const lv = buildCandidate(P, rng);
    if (!lv) continue;
    const an = analyseLevel(lv, rng);
    if (an.ok) { lv.metrics = an.metrics; lv.number = L; lv.target = target; lv.tier = an.metrics.tier; return lv; }
  }
  throw new Error('Could not generate level ' + L);
}

// ---------- Ten hand-made levels ----------
const HAND_LEVELS = [
  { map: ['abcd', 'abcd'], buses: { a: 'Rv', b: 'Bv', c: 'Rv', d: 'Bv' }, queue: 'RRRR BBBB RRRR BBBB', hints: true,
    tip: 'Tap the glowing bus. It drives round to a bay and passengers of its colour hop on.' },
  { map: ['aa..bb', 'c....d', 'c.e..d', '...e..'], buses: { a: 'R<', b: 'B>', c: 'Rv', d: 'Bv', e: 'R3' }, queue: 'RRRR BBBB RRRR BBBB RRRR', hints: true,
    tip: 'Buses drive the way the arrow on the roof points, even diagonally.' },
  { map: ['.aa..', '.b.cc', '.b.de', '...de'], buses: { a: 'G<', b: 'R^', c: 'B>', d: 'Gv', e: 'Rv' }, queue: 'RRRR GGGG BBBB RRRR GGGG', hints: true,
    tip: 'Something in the way? The bus bumps back. Move the blocking bus first.' },
  { map: ['aaa..', 'b..c.', 'b..c.', 'b..cd', 'eee.d', '....d'], buses: { a: 'R>', b: 'Bv', c: 'Y^', d: 'Rv', e: 'B<' },
    queue: 'RRRBBBRRRYYYYYYBBBRRRRRRBBBBBB', hints: true, tip: 'Longer buses carry more people: 12, 18 or 30 seats.' },
  { map: ['ab.cd', 'ab.cd', '..e..', 'f.e..', 'f....'], buses: { a: 'R^', b: 'Gv', c: 'B^', d: 'Rv', e: 'G^', f: 'B^' },
    queue: 'RGBRGBRGBRGB RRGGBBRRGGBB', hints: true, tip: 'People walk round the loop. Anyone whose colour matches a bus in a bay hops on. Use several bays at once!' },
  { map: ['aabb.c', 'd....c', 'd.ee..', 'fgg..h', 'f..i.h', '....i.'],
    buses: { a: 'R<', b: 'B>', c: 'Gv', d: 'G^', e: 'R<', f: 'Bv', g: 'G>', h: 'Rv', i: 'B7' }, queue: 'RRRRBBBBRRGGRRGGGGGGBBBBRRRRGGGGBBBB',
    tip: 'Some buses block others. Plan your order!' },
  { map: ['aa.bb.', 'c..d.e', 'c..d.e', 'ff.gg.', 'hk.i..', 'h.kijj'],
    buses: { a: 'R<', b: 'B>', c: 'G^', d: 'Yv', e: 'R^', f: 'B>', g: 'Y>', h: 'Gv', i: 'Rv', j: 'B>', k: 'G3' },
    queue: 'RRBBRRBBGGGGYYYYRRRRBBBBGGYYGGYYRRRRBBBBGGGG' },
  { map: ['aaa.b.', 'cgggb.', 'c...bd', 'c.eeed', 'fff..d', '...hhh', 'iii...'],
    buses: { a: 'R>', b: 'B^', c: 'G^', d: 'Yv', e: 'R<', f: 'G<', g: 'B>', h: 'Y>', i: 'R>' },
    queue: 'RRRBBBRRRBBBGGGYYYGGGYYYRRRBBBRRRBBBGGGGGGYYYYYYRRRRRR' },
  { map: ['aab.cc', 'd.b.e.', 'd.ffe.', 'gg..hh', 'i.jj.k', 'i..m.k', '.ll.m.'],
    buses: { a: 'R<', b: 'B^', c: 'G>', d: 'Y^', e: 'R^', f: 'B<', g: 'G>', h: 'Y>', i: 'Rv', j: 'B<', k: 'Gv', l: 'Y>', m: 'Y7' },
    queue: 'BBYYBBYYRRGGRRGGYYYYBBBBRRRRGGGGBBBBYYYYRRRRGGGGYYYY' },
  { map: ['a.bb.cc', 'a.d..e.', 'ffd.ge.', 'h..ig.j', 'h..i..j', 'kk..ll.', '..mm...'],
    buses: { a: 'R^', b: 'B>', c: 'G>', d: 'Y^', e: 'Pv', f: 'B<', g: 'G^', h: 'Y^', i: 'Pv', j: 'Bv', k: 'G>', l: 'Y>', m: 'R<' },
    queue: 'RRBBRRBB GYGYGYGY PBGYPBGYRBGYRBGY PPBBGGYYPPBBGGYY RRPP', window: 12 },
];
function handLevel(n) {
  const lv = parseHand(HAND_LEVELS[n - 1]);
  const an = analyseLevel(lv, mulberry32(hashStr('hand:' + n)));
  if (!an.ok) throw new Error('Hand-made level ' + n + ' failed the solver: ' + an.why);
  lv.metrics = an.metrics; lv.number = n; lv.target = tierFor(n); lv.tier = an.metrics.tier;
  return lv;
}
function dailyLevel(dateStr) {
  const seed = hashStr('bus-crowd-daily:' + dateStr);
  const eq = 30 + (seed % 60); // plays like a level between 30 and 89
  const lv = generateLevel(eq, { seed, tier: 'normal' });
  lv.daily = dateStr; lv.number = 0;
  return lv;
}
// ===================== END CORE =====================
if (typeof module !== 'undefined') module.exports = {
  COLOUR_KEYS, DV, CAP_BY_LEN, BUS_W, BUS_GAP, mulberry32, hashStr, parseHand, compile, initState, cloneState, isPresent, blockReason,
  makeBox, busBox, sweepBox, moveBox, boxesOverlap, boxCorners, contactDist,
  legalMoves, applyMove, boardAll, isWin, stateKey, makeSolver, minBaysNeeded, jamRate, earlySafe, classify, analyseLevel,
  levelParams, buildCandidate, prepQueue, onLoop, generateLevel, handLevel, dailyLevel, tierFor, HAND_LEVELS,
};
