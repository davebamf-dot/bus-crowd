// ===================== CORE: rules, solver, generator, levels =====================
// Pure logic, no DOM. Loaded by the game and by the Node test script.
'use strict';
const COLOUR_KEYS = 'RBGYPOKC';
const DIR_V = { U: [0, -1], R: [1, 0], D: [0, 1], L: [-1, 0] };
const DIRS = 'URDL';
const CAP_BY_LEN = { 2: 4, 3: 6, 4: 10 };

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

// Cells of a bus whose FRONT (nose) is at x,y, body extending backwards.
function busCells(x, y, dir, len, w) {
  const [dx, dy] = DIR_V[dir]; const out = [];
  for (let i = 0; i < len; i++) out.push((y - dy * i) * w + (x - dx * i));
  return out;
}

// ---------- Hand-made level parser (ASCII maps) ----------
// map: rows of chars, '.' empty, '#' barrier, letters = bus ids.
// buses: id -> colour letter + arrow (^ > v <) + optional flags: ? mystery, L1 lock tag, K1 key tag, F3 frozen.
function parseHand(def) {
  const rows = def.map, h = rows.length, w = rows[0].length;
  const cells = {}, barriers = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const ch = rows[y][x];
    if (ch === '.') continue;
    if (ch === '#') { barriers.push([x, y]); continue; }
    (cells[ch] = cells[ch] || []).push([x, y]);
  }
  const buses = [];
  for (const id of Object.keys(def.buses)) {
    const spec = def.buses[id];
    const c = COLOUR_KEYS.indexOf(spec[0]);
    const dir = { '^': 'U', '>': 'R', 'v': 'D', '<': 'L' }[spec[1]];
    const cs = cells[id];
    if (!cs || c < 0 || !dir) throw new Error('Bad bus ' + id);
    const [dx, dy] = DIR_V[dir];
    let front = cs[0];
    for (const p of cs) if (p[0] * dx + p[1] * dy > front[0] * dx + front[1] * dy) front = p;
    const b = { x: front[0], y: front[1], dir, len: cs.length, c };
    const want = busCells(b.x, b.y, dir, b.len, w).sort().join();
    const got = cs.map(p => p[1] * w + p[0]).sort().join();
    if (want !== got || !CAP_BY_LEN[b.len]) throw new Error('Bus ' + id + ' is not a straight 2-4 cell bus along its arrow');
    const rest = spec.slice(2); let m;
    if (rest.includes('?')) b.mystery = true;
    if ((m = /L(\d)/.exec(rest))) b.lock = +m[1];
    if ((m = /K(\d)/.exec(rest))) b.key = +m[1];
    if ((m = /F(\d+)/.exec(rest))) b.frozen = +m[1];
    buses.push(b);
  }
  return {
    w, h, bays: def.bays || 5, buses, barriers, tunnels: def.tunnels || [],
    queue: [...def.queue.replace(/\s/g, '')].map(ch => COLOUR_KEYS.indexOf(ch)),
    hidden: [], moveLimit: def.moveLimit || 0, tip: def.tip || null, hints: !!def.hints,
  };
}

// ---------- Compile a level into a fast static structure ----------
function compile(lv) {
  const { w, h } = lv, N = w * h;
  const wall = new Uint8Array(N);
  for (const [x, y] of lv.barriers) wall[y * w + x] = 1;
  const buses = [];
  const mk = (b, tunnel, ti) => ({
    id: buses.length, x: b.x, y: b.y, dir: b.dir, len: b.len, c: b.c, cap: CAP_BY_LEN[b.len],
    cells: busCells(b.x, b.y, b.dir, b.len, w), mystery: !!b.mystery, lock: b.lock || 0, key: b.key || 0,
    frozen: b.frozen || 0, tunnel, ti,
  });
  for (const b of lv.buses) buses.push(mk(b, -1, 0));
  const tunnels = [];
  (lv.tunnels || []).forEach((t, tIdx) => {
    wall[t.y * w + t.x] = 2;
    const [dx, dy] = DIR_V[t.dir]; const ids = [];
    t.buses.forEach((tb, k) => {
      ids.push(buses.length);
      buses.push(mk({ x: t.x + dx * tb.len, y: t.y + dy * tb.len, dir: t.dir, len: tb.len, c: tb.c }, tIdx, k));
    });
    tunnels.push({ x: t.x, y: t.y, dir: t.dir, cell: t.y * w + t.x, ids });
  });
  const keyOf = {};
  for (const b of buses) if (b.key) keyOf[b.key] = b.id;
  for (const b of buses) {
    const [dx, dy] = DIR_V[b.dir]; const p = [];
    let x = b.x + dx, y = b.y + dy;
    while (x >= 0 && y >= 0 && x < w && y < h) { p.push(y * w + x); x += dx; y += dy; }
    b.path = p;
  }
  return { w, h, N, wall, buses, n: buses.length, tunnels, keyOf, queue: lv.queue.slice(), bays: lv.bays };
}

// ---------- State ----------
function initState(S, bays) {
  return { rem: new Uint8Array(S.n), lo: 0, hi: 0, exits: 0, qi: 0, bays: new Array(bays || S.bays).fill(null) };
}
function cloneState(st) {
  return { rem: st.rem.slice(), lo: st.lo, hi: st.hi, exits: st.exits, qi: st.qi, bays: st.bays.map(b => b ? { ...b } : null) };
}
// Grid of bus ids: -1 empty, -2 wall/tunnel. Tunnel buses appear when the space in front of the tunnel is clear.
function occupancy(S, st) {
  const occ = new Int16Array(S.N).fill(-1);
  for (let i = 0; i < S.N; i++) if (S.wall[i]) occ[i] = -2;
  for (const b of S.buses) { if (b.tunnel >= 0 || st.rem[b.id]) continue; for (const c of b.cells) occ[c] = b.id; }
  for (const t of S.tunnels) {
    let nid = -1;
    for (const id of t.ids) if (!st.rem[id]) { nid = id; break; }
    if (nid < 0) continue;
    const b = S.buses[nid];
    if (b.cells.every(c => occ[c] === -1)) for (const c of b.cells) occ[c] = nid;
  }
  return occ;
}
// null if the bus can drive out, otherwise why not.
function blockReason(S, st, occ, id) {
  const b = S.buses[id];
  if (occ[b.cells[0]] !== id) return 'absent';
  if (b.lock && !st.rem[S.keyOf[b.lock]]) return 'locked';
  if (b.frozen && st.exits < b.frozen) return 'frozen';
  for (const c of b.path) if (occ[c] !== -1) return 'blocked';
  return null;
}
const freeBay = st => st.bays.indexOf(null);
function legalMoves(S, st) {
  if (freeBay(st) < 0) return [];
  const occ = occupancy(S, st), out = [];
  for (const b of S.buses) if (!st.rem[b.id] && blockReason(S, st, occ, b.id) === null) out.push(b.id);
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
// Front passenger boards a matching bus (the one with fewest seats left), repeat.
function boardAll(S, st, ev) {
  const Q = S.queue;
  while (st.qi < Q.length) {
    const c = Q[st.qi]; let best = -1, br = 1e9;
    for (let s = 0; s < st.bays.length; s++) {
      const b = st.bays[s];
      if (b && b.c === c && b.fill < b.cap && b.cap - b.fill < br) { br = b.cap - b.fill; best = s; }
    }
    if (best < 0) break;
    const b = st.bays[best]; b.fill++;
    if (ev) ev.push({ t: 'board', slot: best, id: b.id, qi: st.qi, c });
    st.qi++;
    if (b.fill === b.cap) { st.bays[best] = null; if (ev) ev.push({ t: 'depart', slot: best, id: b.id }); }
  }
}
const isWin = (S, st) => st.exits === S.n && st.qi === S.queue.length;
function stateKey(st) {
  const arr = [];
  for (const b of st.bays) if (b) arr.push(b.c * 10000 + b.cap * 100 + b.fill);
  arr.sort((a, b) => a - b);
  return st.lo + ',' + st.hi + ',' + st.qi + '|' + arr.join(',') + '|' + st.bays.length;
}

// ---------- Solver (memoised DFS with colour-aware move ordering) ----------
const OUT_OF_BUDGET = { budget: true };
function makeSolver(S, budget) {
  const memo = new Map(), next = new Map(); let nodes = 0;
  const dist = new Array(8);
  function order(st, moves) {
    dist.fill(1e6); const Q = S.queue; let found = 0;
    for (let i = st.qi; i < Q.length && found < 8; i++) if (dist[Q[i]] === 1e6) { dist[Q[i]] = i - st.qi; found++; }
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
      const front = S.queue[st.qi];
      const match = mv.filter(i => S.buses[i].c === front);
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
  if (slack <= 0 && m.jamRate >= 0.5) return 'super';
  if (slack <= 1 && m.jamRate >= 0.3) return 'hard';
  return 'normal';
}
function analyseLevel(lv, rng, opts) {
  const S = compile(lv);
  const seats = new Array(8).fill(0), pas = new Array(8).fill(0);
  for (const b of S.buses) seats[b.c] += b.cap;
  for (const c of S.queue) pas[c]++;
  for (let c = 0; c < 8; c++) if (seats[c] !== pas[c]) return { ok: false, why: 'counts' };
  const solver = makeSolver(S, (opts && opts.budget) || 60000);
  const r = solver.solvable(initState(S));
  if (r !== true) return { ok: false, why: r === null ? 'budget' : 'unsolvable' };
  if (!earlySafe(S, solver, 3)) return { ok: false, why: 'early' };
  const m = {
    minMoves: S.n, bays: lv.bays,
    minBays: minBaysNeeded(S, lv.bays, 25000),
    jamRate: jamRate(S, lv.bays, rng, 40),
    colours: new Set(S.queue).size,
  };
  m.tier = classify(m);
  return { ok: true, metrics: m };
}

// ---------- Generator ----------
function levelParams(L, tier, rng, relax) {
  const P = { w: 6, h: 7, colours: 3, buses: 8, sizes: [2], bays: 5, barriers: 0, mystery: 0, locks: 0, frozen: 0, tunnels: 0,
    mysteryPass: 0, moveLimit: false, mixK: 2, k0: 2, rampEvery: 3, friendly: 0.6, run: 3, chain: 1.5, follow: 0.6 };
  if (L <= 20) {
    const t = Math.max(0, (L - 11) / 9);
    P.colours = L < 15 ? 3 : 4; P.buses = 8 + Math.round(t * 4); P.sizes = [rng() < 0.5 ? 2 : 3];
    P.mixK = 2 + (rng() < t ? 1 : 0);
  } else if (L <= 50) {
    const t = (L - 21) / 29;
    P.w = 7; P.h = 8; P.colours = L < 36 ? 4 : 5; P.buses = 12 + Math.round(t * 6); P.sizes = [2, 2, 3, 3, 4];
    P.barriers = rint(rng, 1, 3); P.mystery = L >= 26 ? rint(rng, 1, 3) : 0; P.mixK = 3; P.friendly = 0.45; P.chain = 2;
  } else if (L <= 100) {
    const t = (L - 51) / 49;
    P.w = L < 76 ? 7 : 8; P.h = 9; P.colours = L < 76 ? 5 : 6; P.buses = 16 + Math.round(t * 6); P.sizes = [2, 2, 3, 3, 4];
    P.barriers = rint(rng, 1, 3); P.mystery = rint(rng, 0, 2); P.locks = rint(rng, 1, 2); P.frozen = L >= 56 ? rint(rng, 1, 2) : 0;
    P.tunnels = L >= 61 && rng() < 0.6 ? 1 : 0; P.bays = (L >= 66 && L % 3 === 0) ? 4 : 5; P.mixK = 3; P.friendly = 0.35; P.chain = 2.5;
  } else {
    const t = Math.min(1, (L - 101) / 150);
    P.w = 8; P.h = 10; P.colours = Math.min(8, 6 + Math.round(t * 2)); P.buses = 20 + Math.round(t * 6); P.sizes = [2, 2, 3, 3, 4];
    P.barriers = rint(rng, 2, 4); P.mystery = rint(rng, 1, 3); P.locks = rint(rng, 1, 3); P.frozen = rint(rng, 1, 2);
    P.tunnels = rng() < 0.7 ? 1 : 0; P.mysteryPass = rint(rng, 3, 8); P.bays = L % 3 === 0 ? 4 : 5; P.moveLimit = L % 2 === 1;
    P.mixK = 3; P.friendly = 0.3; P.chain = 3;
  }
  if (tier !== 'normal') { P.bays = 5; P.rampEvery = 4; }
  if (tier === 'hard') { P.mixK = P.bays - 1; P.friendly *= 0.6; P.buses += 2; P.distinct = true; P.colours = Math.max(P.colours, P.bays - 1); }
  if (tier === 'super') { P.mixK = P.bays; P.friendly *= 0.3; P.buses += 3; P.distinct = true; P.colours = Math.max(P.colours, P.bays); }
  if (relax) {
    if (tier === 'normal') { P.mixK = Math.max(2, P.mixK - relax); P.friendly = Math.min(0.9, P.friendly + 0.15 * relax); }
    else { P.rampEvery += relax; P.buses -= relax; }
  }
  P.colours = Math.max(2, Math.min(P.colours, Math.floor(P.buses / 2)));
  // Grow the car park so it is never packed more than about 60% full.
  const avg = P.sizes.reduce((a, b) => a + b, 0) / P.sizes.length;
  while (P.w * P.h * 0.6 < P.buses * avg) {
    if (P.h < 11 && P.h <= P.w + 2) P.h++; else if (P.w < 9) P.w++; else { P.buses--; }
  }
  return P;
}

function buildCandidate(P, rng) {
  const { w, h } = P, N = w * h;
  const inb = (x, y) => x >= 0 && y >= 0 && x < w && y < h;
  const wall = new Uint8Array(N), noPath = new Uint8Array(N), reserved = new Uint8Array(N);
  const barriers = [], tunnels = [];
  // Tunnels sit on the outer edge facing inwards; their lane is kept free of barriers and other tunnels.
  for (let t = 0; t < P.tunnels; t++) {
    for (let a = 0; a < 60; a++) {
      const dir = DIRS[Math.floor(rng() * 4)], [dx, dy] = DIR_V[dir];
      let x, y;
      if (dir === 'R') { x = 0; y = rint(rng, 1, h - 2); } else if (dir === 'L') { x = w - 1; y = rint(rng, 1, h - 2); }
      else if (dir === 'D') { y = 0; x = rint(rng, 1, w - 2); } else { y = h - 1; x = rint(rng, 1, w - 2); }
      const i = y * w + x;
      if (wall[i] || reserved[i]) continue;
      const lane = []; let lx = x + dx, ly = y + dy;
      while (inb(lx, ly)) { lane.push(ly * w + lx); lx += dx; ly += dy; }
      if (lane.length < 4 || lane.some(c => wall[c] || reserved[c])) continue;
      const count = rint(rng, 2, 3), tb = [];
      const sz = P.sizes.filter(s => s <= 3);
      for (let k = 0; k < count; k++) tb.push({ len: sz.length ? pick(rng, sz) : 2, c: -1 });
      const maxLen = Math.max(...tb.map(b => b.len));
      wall[i] = 2; reserved[i] = 1;
      for (const c of lane) reserved[c] = 1;
      for (let k = 0; k < maxLen; k++) noPath[lane[k]] = 1;
      tunnels.push({ x, y, dir, buses: tb });
      break;
    }
  }
  for (let k = 0; k < P.barriers; k++) {
    for (let a = 0; a < 40; a++) {
      const x = rint(rng, 0, w - 1), y = rint(rng, 0, h - 1), i = y * w + x;
      if (wall[i] || reserved[i]) continue;
      wall[i] = 1; barriers.push([x, y]); break;
    }
  }
  // Reverse construction: each new bus needs a clear path past the buses already placed,
  // so the reverse of the placement order is always a valid way to empty the car park.
  const occ = new Int16Array(N).fill(-1), placed = [];
  const nTunnelBuses = tunnels.reduce((s, t) => s + t.buses.length, 0);
  const target = P.buses - nTunnelBuses;
  let fails = 0;
  while (placed.length < target && fails < 300) {
    let best = null, bestS = -1;
    for (let k = 0; k < 16; k++) {
      const len = pick(rng, P.sizes), dir = DIRS[Math.floor(rng() * 4)], [dx, dy] = DIR_V[dir];
      const x = rint(rng, 0, w - 1), y = rint(rng, 0, h - 1);
      const cells = []; let ok = true;
      for (let j = 0; j < len; j++) {
        const cx = x - dx * j, cy = y - dy * j;
        if (!inb(cx, cy)) { ok = false; break; }
        const c = cy * w + cx;
        if (occ[c] >= 0 || wall[c]) { ok = false; break; }
        cells.push(c);
      }
      if (!ok) continue;
      const path = []; let px = x + dx, py = y + dy;
      while (inb(px, py)) {
        const c = py * w + px;
        if (occ[c] >= 0 || wall[c] || noPath[c]) { ok = false; break; }
        path.push(c); px += dx; py += dy;
      }
      if (!ok) continue;
      let s = rng();
      for (const pb of placed) if (pb.path.some(c => cells.includes(c))) s += P.chain;
      if (s > bestS) { bestS = s; best = { x, y, dir, len, cells, path }; }
    }
    if (!best) { fails++; continue; }
    for (const c of best.cells) occ[c] = placed.length;
    placed.push(best);
  }
  if (placed.length < Math.max(4, target - 2)) return null;
  const buses = placed.map(p => ({ x: p.x, y: p.y, dir: p.dir, len: p.len, c: 0 }));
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
  const lv = { w, h, bays: P.bays, buses, barriers, tunnels, queue: [], hidden: [], moveLimit: 0 };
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
  let fallback = null, fbDist = 9;
  const tries = target === 'normal' ? 36 : 60;
  for (let attempt = 0; attempt < tries; attempt++) {
    const relax = Math.floor(attempt / (tries / 3));
    const rng = mulberry32((base + Math.imul(attempt, 2654435761)) >>> 0);
    const P = levelParams(L, target, rng, relax);
    const lv = buildCandidate(P, rng);
    if (!lv) continue;
    const an = analyseLevel(lv, rng);
    if (!an.ok) continue;
    lv.metrics = an.metrics; lv.number = L; lv.target = target;
    if (an.metrics.tier === target) { lv.tier = target; return lv; }
    const d = Math.abs(TIER_RANK[an.metrics.tier] - TIER_RANK[target]);
    if (d < fbDist) { fbDist = d; fallback = lv; }
  }
  if (fallback) { fallback.tier = fallback.metrics.tier; return fallback; } // label honestly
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
    tip: 'Tap the glowing bus. It drives to a bay and passengers of its colour hop on.' },
  { map: ['aa.bb', 'c.e.d', 'c.e.d'], buses: { a: 'R<', b: 'B>', c: 'Rv', d: 'Bv', e: 'R^' }, queue: 'RRRR BBBB RRRR BBBB RRRR', hints: true,
    tip: 'Buses only drive the way the arrow on the roof points.' },
  { map: ['.aa..', '.b.cc', '.b.de', '...de'], buses: { a: 'G<', b: 'R^', c: 'B>', d: 'Gv', e: 'Rv' }, queue: 'RRRR GGGG BBBB RRRR GGGG', hints: true,
    tip: 'Something in the way? The bus bumps back. Move the blocking bus first.' },
  { map: ['aaa..', 'b..c.', 'b..c.', 'b..cd', 'eee.d', '....d'], buses: { a: 'R>', b: 'Bv', c: 'Y^', d: 'Rv', e: 'B<' },
    queue: 'RRRBBBRRRYYYYYYBBBRRRRRRBBBBBB', hints: true, tip: 'Longer buses carry more people: 4, 6 or 10 seats.' },
  { map: ['ab.cd', 'ab.cd', '..e..', 'f.e..', 'f....'], buses: { a: 'R^', b: 'Gv', c: 'B^', d: 'Rv', e: 'G^', f: 'B^' },
    queue: 'RGBRGBRGBRGB RRGGBBRRGGBB', hints: true, tip: 'Only the front passenger can board. Fill several bays to keep the queue moving.' },
  { map: ['aabb.c', 'd....c', 'd.ee..', 'fgg..h', 'f....h', '......'],
    buses: { a: 'R<', b: 'B>', c: 'Gv', d: 'G^', e: 'R<', f: 'Bv', g: 'G>', h: 'Rv' }, queue: 'RRRRBBBBRRGGRRGGGGGGBBBBRRRRGGGG',
    tip: 'Some buses block others. Plan your order!' },
  { map: ['aa.bb.', 'c..d.e', 'c..d.e', 'ff.gg.', 'h..i..', 'h..ijj'],
    buses: { a: 'R<', b: 'B>', c: 'G^', d: 'Yv', e: 'R^', f: 'B>', g: 'Y>', h: 'Gv', i: 'Rv', j: 'B>' },
    queue: 'RRBBRRBBGGGGYYYYRRRRBBBBGGYYGGYYRRRRBBBB' },
  { map: ['aaa.b.', 'cgggb.', 'c...bd', 'c.eeed', 'fff..d', '...hhh', 'iii...'],
    buses: { a: 'R>', b: 'B^', c: 'G^', d: 'Yv', e: 'R<', f: 'G<', g: 'B>', h: 'Y>', i: 'R>' },
    queue: 'RRRBBBRRRBBBGGGYYYGGGYYYRRRBBBRRRBBBGGGGGGYYYYYYRRRRRR' },
  { map: ['aab.cc', 'd.b.e.', 'd.ffe.', 'gg..hh', 'i.jj.k', 'i....k', '.ll...'],
    buses: { a: 'R<', b: 'B^', c: 'G>', d: 'Y^', e: 'R^', f: 'B<', g: 'G>', h: 'Y>', i: 'Rv', j: 'B<', k: 'Gv', l: 'Y>' },
    queue: 'BBYYBBYYRRGGRRGGYYYYBBBBRRRRGGGGBBBBYYYYRRRRGGGG' },
  { map: ['a.bb.cc', 'a.d..e.', 'ffd.ge.', 'h..ig.j', 'h..i..j', 'kk..ll.', '..mm...'],
    buses: { a: 'R^', b: 'B>', c: 'G>', d: 'Y^', e: 'Rv', f: 'B<', g: 'G^', h: 'Y^', i: 'Rv', j: 'Bv', k: 'G>', l: 'Y>', m: 'R<' },
    queue: 'RRBBRRBB GYGYGYGY RBGYRBGYRBGYRBGY RRBBGGYYRRBBGGYY RRRR' },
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
  COLOUR_KEYS, DIR_V, CAP_BY_LEN, mulberry32, hashStr, parseHand, compile, initState, cloneState, occupancy, blockReason,
  legalMoves, applyMove, boardAll, isWin, stateKey, makeSolver, minBaysNeeded, jamRate, earlySafe, classify, analyseLevel,
  levelParams, buildCandidate, generateLevel, handLevel, dailyLevel, tierFor, HAND_LEVELS,
};
