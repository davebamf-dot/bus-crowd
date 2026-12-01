// ===================== GAME: save, audio, rendering, input, screens =====================
'use strict';
// ---------- Save (this device only) ----------
const SAVE_KEY = 'bus-crowd-save-v1';
const BOOSTER_KEYS = ['bay', 'shuffle', 'lift', 'sort', 'undo'];
const BOOSTER_PRICE = 60;
function defaultSave() {
  return { v: 1, unlocked: 1, stars: {}, coins: 0, boosters: { bay: 2, shuffle: 2, lift: 2, sort: 2, undo: 2 },
    settings: { sfx: true, music: true, vibe: true, cb: false }, seen: {}, owned: { bus: ['classic'], station: ['day'] },
    skin: { bus: 'classic', station: 'day' }, daily: {}, rewarded: {} };
}
function loadSave() {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (s && s.v === 1) {
      const d = defaultSave();
      return Object.assign(d, s, { settings: Object.assign(d.settings, s.settings || {}), boosters: Object.assign(d.boosters, s.boosters || {}),
        owned: Object.assign(d.owned, s.owned || {}), skin: Object.assign(d.skin, s.skin || {}) });
    }
  } catch (e) { /* storage unavailable: play without saving */ }
  return defaultSave();
}
let SAVE = loadSave();
function persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(SAVE)); } catch (e) { /* ignore */ } }

// ---------- Audio (synthesised, no files) ----------
const AU = {
  ctx: null, sfx: null, mus: null, noiseBuf: null, timer: null, step: 0, nextT: 0, playing: false,
  init() {
    if (AU.ctx) { if (AU.ctx.state === 'suspended') AU.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const c = AU.ctx = new AC();
    const master = c.createGain(); master.gain.value = 0.8; master.connect(c.destination);
    AU.sfx = c.createGain(); AU.sfx.connect(master);
    AU.mus = c.createGain(); AU.mus.connect(master);
    const len = c.sampleRate * 0.6; AU.noiseBuf = c.createBuffer(1, len, c.sampleRate);
    const d = AU.noiseBuf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    AU.apply();
  },
  apply() {
    if (!AU.ctx) return;
    AU.sfx.gain.value = SAVE.settings.sfx ? 0.7 : 0;
    AU.mus.gain.value = SAVE.settings.music ? 0.55 : 0;
    if (SAVE.settings.music) AU.startMusic(); else AU.stopMusic();
  },
  tone(f, dur, type, vol, t, f2, dest) {
    const c = AU.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest || AU.sfx); o.start(t); o.stop(t + dur + 0.02);
  },
  noise(dur, vol, t, freq, type) {
    const c = AU.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = AU.noiseBuf; f.type = type || 'lowpass'; f.frequency.value = freq;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(AU.sfx); s.start(t); s.stop(t + dur);
  },
  play(name, delay) {
    if (!AU.ctx || !SAVE.settings.sfx) return;
    const t = AU.ctx.currentTime + Math.max(0, delay || 0);
    switch (name) {
      case 'click': AU.tone(620, 0.05, 'triangle', 0.08, t); break;
      case 'go': AU.tone(260, 0.22, 'sawtooth', 0.035, t, 620); AU.noise(0.25, 0.08, t, 900); break;
      case 'bump': AU.tone(130, 0.16, 'sine', 0.35, t, 70); AU.noise(0.12, 0.25, t, 500); break;
      case 'deny': AU.tone(200, 0.09, 'square', 0.05, t); AU.tone(160, 0.12, 'square', 0.05, t + 0.09); break;
      case 'board': { const f = 700 + Math.random() * 220; AU.tone(f, 0.08, 'sine', 0.09, t, f * 1.5); break; }
      case 'depart': AU.tone(392, 0.12, 'square', 0.04, t); AU.tone(330, 0.16, 'square', 0.04, t + 0.14); AU.noise(0.45, 0.12, t + 0.1, 1400, 'bandpass'); break;
      case 'arrive': AU.tone(520, 0.07, 'triangle', 0.06, t); break;
      case 'win': [523, 659, 784, 1047].forEach((f, i) => AU.tone(f, 0.25, 'triangle', 0.12, t + i * 0.11)); break;
      case 'jam': AU.tone(330, 0.5, 'sawtooth', 0.05, t, 140); break;
      case 'coin': AU.tone(988, 0.08, 'square', 0.04, t); AU.tone(1319, 0.2, 'square', 0.04, t + 0.08); break;
      case 'booster': [880, 1109, 1319, 1760].forEach((f, i) => AU.tone(f, 0.12, 'sine', 0.07, t + i * 0.05)); break;
      case 'unlock': AU.tone(880, 0.1, 'triangle', 0.08, t); AU.tone(1175, 0.18, 'triangle', 0.08, t + 0.1); break;
      case 'crack': AU.noise(0.2, 0.2, t, 3000, 'highpass'); AU.tone(1400, 0.08, 'triangle', 0.05, t); break;
    }
  },
  startMusic() {
    if (AU.playing || !AU.ctx) return;
    AU.playing = true; AU.nextT = AU.ctx.currentTime + 0.1;
    AU.timer = setInterval(AU.sched, 120);
  },
  stopMusic() { AU.playing = false; clearInterval(AU.timer); },
  sched() {
    if (!AU.ctx || document.hidden) return;
    const spb = 60 / 100 / 2;
    while (AU.nextT < AU.ctx.currentTime + 0.4) {
      const st = AU.step, bar = Math.floor(st / 8) % 4, i = st % 8;
      const ch = [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]][bar];
      const hz = m => 440 * Math.pow(2, (m - 69) / 12);
      if (i === 0 || i === 4) AU.tone(hz(ch[0] - 12), 0.4, 'triangle', 0.09, AU.nextT, null, AU.mus);
      AU.tone(hz(ch[[0, 1, 2, 1, 0, 2, 1, 2][i]] + 12), 0.2, 'sine', 0.035, AU.nextT, null, AU.mus);
      if (i === 6 && bar % 2 === 1) AU.tone(hz(ch[2] + 24), 0.3, 'sine', 0.02, AU.nextT, null, AU.mus);
      AU.nextT += spb; AU.step++;
    }
  },
};
function vibe(ms) { if (SAVE.settings.vibe && navigator.vibrate) try { navigator.vibrate(ms); } catch (e) { /* ignore */ } }
document.addEventListener('visibilitychange', () => { if (AU.ctx) { if (document.hidden) AU.ctx.suspend(); else AU.ctx.resume(); } });

// ---------- Visual themes ----------
const PALETTES = {
  std: ['#ef4444', '#3b82f6', '#22c55e', '#facc15', '#a855f7', '#f97316', '#ec4899', '#06b6d4'],
  cb: ['#D55E00', '#0072B2', '#009E73', '#F0E442', '#CC79A7', '#E69F00', '#882255', '#56B4E9'],
};
const COLOUR_NAMES = ['Red', 'Blue', 'Green', 'Yellow', 'Purple', 'Orange', 'Pink', 'Cyan'];
const SYMBOL_NAMES = ['circle', 'triangle', 'square', 'diamond', 'star', 'cross', 'heart', 'hexagon'];
const STATIONS = {
  day: { name: 'Sunny Day', price: 0, bg: '#bfe3f2', kerb: '#a3b1be', park: '#5b6573', line: 'rgba(255,255,255,.14)', bay: '#4a5563', bayLine: '#facc15', plat: '#e8dcc6', tile: 'rgba(0,0,0,.05)', edge: '#facc15', text: '#14212e' },
  night: { name: 'Night Lights', price: 150, bg: '#14213a', kerb: '#33415c', park: '#252f40', line: 'rgba(160,200,255,.12)', bay: '#1d2533', bayLine: '#fde047', plat: '#3b4660', tile: 'rgba(255,255,255,.05)', edge: '#fde047', text: '#e8eef6' },
  seaside: { name: 'Seaside', price: 250, bg: '#8fd3e8', kerb: '#e9d7a8', park: '#6b7a86', line: 'rgba(255,255,255,.16)', bay: '#56636f', bayLine: '#ffffff', plat: '#f3e2b3', tile: 'rgba(160,120,60,.09)', edge: '#38bdf8', text: '#14212e' },
};
const BUS_SKINS = { classic: { name: 'Classic', price: 0 }, retro: { name: 'Retro Stripe', price: 150 }, coach: { name: 'Luxury Coach', price: 250 } };
const PAL = () => SAVE.settings.cb ? PALETTES.cb : PALETTES.std;
const TH = () => STATIONS[SAVE.skin.station] || STATIONS.day;
const ROT = { U: 0, R: Math.PI / 2, D: Math.PI, L: -Math.PI / 2 };
let PATS = null;
function makePatterns(c) {
  PATS = [];
  for (let i = 0; i < 8; i++) {
    const p = document.createElement('canvas'); p.width = p.height = 12;
    const g = p.getContext('2d'); g.strokeStyle = g.fillStyle = 'rgba(255,255,255,.5)'; g.lineWidth = 2.2;
    g.beginPath();
    switch (i) {
      case 0: g.moveTo(-2, 14); g.lineTo(14, -2); break;
      case 1: g.arc(6, 6, 2.2, 0, 7); g.fill(); break;
      case 2: g.moveTo(0, 3); g.lineTo(12, 3); g.moveTo(0, 9); g.lineTo(12, 9); break;
      case 3: g.fillRect(0, 0, 6, 6); g.fillRect(6, 6, 6, 6); break;
      case 4: g.moveTo(6, 0); g.lineTo(6, 12); break;
      case 5: g.moveTo(-2, 14); g.lineTo(14, -2); g.moveTo(-2, -2); g.lineTo(14, 14); break;
      case 6: g.moveTo(-2, -2); g.lineTo(14, 14); break;
      case 7: g.arc(6, 6, 3.5, 0, 7); break;
    }
    g.stroke();
    PATS.push(c.createPattern(p, 'repeat'));
  }
}
function shade(hex, a) {
  const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  if (a < 0) { r *= 1 + a; g *= 1 + a; b *= 1 + a; } else { r += (255 - r) * a; g += (255 - g) * a; b += (255 - b) * a; }
  return 'rgb(' + (r | 0) + ',' + (g | 0) + ',' + (b | 0) + ')';
}

// ---------- Drawing primitives ----------
function rr(c, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
function symPath(c, s, x, y, r) {
  c.beginPath();
  switch (s) {
    case 0: c.arc(x, y, r, 0, Math.PI * 2); break;
    case 1: c.moveTo(x, y - r * 1.05); c.lineTo(x + r * 1.0, y + r * 0.78); c.lineTo(x - r * 1.0, y + r * 0.78); c.closePath(); break;
    case 2: c.rect(x - r * 0.82, y - r * 0.82, r * 1.64, r * 1.64); break;
    case 3: c.moveTo(x, y - r * 1.12); c.lineTo(x + r * 0.9, y); c.lineTo(x, y + r * 1.12); c.lineTo(x - r * 0.9, y); c.closePath(); break;
    case 4: for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, d = i % 2 ? r * 0.48 : r * 1.12; c.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d); } c.closePath(); break;
    case 5: { const t = r * 0.38; const p = [[-t, -r], [t, -r], [t, -t], [r, -t], [r, t], [t, t], [t, r], [-t, r], [-t, t], [-r, t], [-r, -t], [-t, -t]]; p.forEach(([a, b], i) => i ? c.lineTo(x + a, y + b) : c.moveTo(x + a, y + b)); c.closePath(); break; }
    case 6: c.moveTo(x, y + r * 0.95); c.bezierCurveTo(x - r * 1.55, y - r * 0.1, x - r * 0.6, y - r * 1.3, x, y - r * 0.45); c.bezierCurveTo(x + r * 0.6, y - r * 1.3, x + r * 1.55, y - r * 0.1, x, y + r * 0.95); c.closePath(); break;
    case 7: for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3; c.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } c.closePath(); break;
  }
}
function drawSym(c, s, x, y, r, fill, stroke) {
  symPath(c, s, x, y, r); c.fillStyle = fill || '#fff'; c.fill();
  c.lineWidth = Math.max(1, r * 0.24); c.strokeStyle = stroke || 'rgba(0,0,0,.5)'; c.stroke();
}
function arrowPath(c, x, y, s) {
  c.beginPath(); c.moveTo(x, y - s); c.lineTo(x + s * 0.82, y - s * 0.08); c.lineTo(x + s * 0.32, y - s * 0.08);
  c.lineTo(x + s * 0.32, y + s * 0.85); c.lineTo(x - s * 0.32, y + s * 0.85); c.lineTo(x - s * 0.32, y - s * 0.08);
  c.lineTo(x - s * 0.82, y - s * 0.08); c.closePath();
}
function drawLock(c, x, y, s, tag) {
  c.lineWidth = s * 0.24; c.strokeStyle = '#e5e7eb'; c.beginPath(); c.arc(x, y - s * 0.28, s * 0.42, Math.PI, 0); c.stroke();
  c.fillStyle = '#fbbf24'; rr(c, x - s * 0.64, y - s * 0.32, s * 1.28, s * 1.0, s * 0.18); c.fill();
  c.lineWidth = s * 0.09; c.strokeStyle = '#92400e'; c.stroke();
  c.fillStyle = '#78350f'; c.font = '900 ' + Math.round(s * 0.75) + 'px system-ui,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(String(tag), x, y + s * 0.2);
}
function drawKey(c, x, y, s, tag) {
  c.save(); c.translate(x, y);
  c.fillStyle = '#fbbf24'; c.strokeStyle = '#92400e'; c.lineWidth = s * 0.1;
  c.beginPath(); c.arc(0, -s * 0.35, s * 0.42, 0, Math.PI * 2); c.fill(); c.stroke();
  rr(c, -s * 0.12, -s * 0.05, s * 0.24, s * 0.95, s * 0.06); c.fill(); c.stroke();
  c.fillRect(s * 0.1, s * 0.55, s * 0.28, s * 0.16); c.fillRect(s * 0.1, s * 0.25, s * 0.22, s * 0.14);
  c.fillStyle = '#78350f'; c.font = '900 ' + Math.round(s * 0.52) + 'px system-ui,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(String(tag), 0, -s * 0.33);
  c.restore();
}
function drawCone(c, x, y, s) {
  c.fillStyle = 'rgba(0,0,0,.25)'; c.beginPath(); c.ellipse(x + s * 0.06, y + s * 0.36, s * 0.42, s * 0.14, 0, 0, 7); c.fill();
  c.fillStyle = '#334155'; rr(c, x - s * 0.4, y + s * 0.22, s * 0.8, s * 0.18, s * 0.05); c.fill();
  c.fillStyle = '#f97316'; c.beginPath(); c.moveTo(x, y - s * 0.45); c.lineTo(x + s * 0.3, y + s * 0.26); c.lineTo(x - s * 0.3, y + s * 0.26); c.closePath(); c.fill();
  c.fillStyle = '#fff'; c.beginPath(); c.moveTo(x - s * 0.13, y - s * 0.13); c.lineTo(x + s * 0.13, y - s * 0.13); c.lineTo(x + s * 0.18, y + s * 0.0); c.lineTo(x - s * 0.18, y + s * 0.0); c.closePath(); c.fill();
}
// A bus drawn nose-up in local space then rotated. bw = width, bl = length.
function drawBus(c, x, y, bw, bl, rot, col, o) {
  o = o || {};
  c.save(); c.translate(x, y); c.rotate(rot);
  if (o.scale && o.scale !== 1) c.scale(o.sx || o.scale, o.scale);
  else if (o.sx) c.scale(o.sx, 1);
  if (o.alpha != null) c.globalAlpha *= o.alpha;
  const skin = SAVE.skin.bus;
  const L = -bw / 2, T = -bl / 2, r = Math.min(bw, bl) * (skin === 'retro' ? 0.38 : 0.24);
  const hidden = !!o.mystery, base = hidden ? '#9aa3af' : PAL()[col];
  if (o.glow) { c.shadowColor = '#fde047'; c.shadowBlur = bw * 0.6; }
  c.fillStyle = 'rgba(0,0,0,0.28)'; rr(c, L + bw * 0.06, T + bw * 0.1, bw, bl, r); c.fill();
  c.shadowBlur = 0;
  c.fillStyle = '#1f2328';
  const ww = bw * 0.13, wh = Math.min(bl * 0.16, bw * 0.34);
  for (const fy of [T + bl * 0.14, T + bl * 0.86 - wh]) { rr(c, L - ww * 0.55, fy, ww, wh, 2); c.fill(); rr(c, L + bw - ww * 0.45, fy, ww, wh, 2); c.fill(); }
  rr(c, L, T, bw, bl, r); c.fillStyle = base; c.fill();
  if (SAVE.settings.cb && !hidden && PATS) { c.fillStyle = PATS[col]; c.fill(); }
  c.lineWidth = Math.max(1, bw * 0.05); c.strokeStyle = hidden ? '#4b5563' : shade(base, -0.4); c.stroke();
  if (skin === 'retro' && !hidden) {
    c.fillStyle = 'rgba(255,255,255,.75)';
    c.fillRect(L + bw * 0.06, T + bl * 0.2, bw * 0.1, bl * 0.62); c.fillRect(L + bw * 0.84, T + bl * 0.2, bw * 0.1, bl * 0.62);
  }
  c.fillStyle = 'rgba(255,255,255,0.18)'; rr(c, L + bw * 0.15, T + bl * 0.12, bw * 0.7, bl * 0.76, r * 0.6); c.fill();
  c.fillStyle = skin === 'coach' ? '#0f172a' : '#2b3a4a';
  rr(c, L + bw * 0.12, T + bw * 0.08, bw * 0.76, bw * 0.26, bw * 0.08); c.fill();
  if (skin === 'coach') { c.fillStyle = 'rgba(15,23,42,.55)'; rr(c, L + bw * 0.03, T + bw * 0.45, bw * 0.08, bl - bw * 0.7, 2); c.fill(); rr(c, L + bw * 0.89, T + bw * 0.45, bw * 0.08, bl - bw * 0.7, 2); c.fill(); }
  const inkDark = 'rgba(0,0,0,.5)';
  if (hidden) {
    c.fillStyle = '#fff'; c.font = '900 ' + Math.round(bw * 0.62) + 'px system-ui,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineWidth = bw * 0.08; c.strokeStyle = '#4b5563'; c.strokeText('?', 0, T + bl * 0.55); c.fillText('?', 0, T + bl * 0.55);
    if (o.arrow !== false && !o.seats) { arrowPath(c, 0, T + bw * 0.62, bw * 0.16); c.fillStyle = '#fff'; c.fill(); }
  } else if (o.seats) {
    const cap = o.cap, rows = cap / 2, top = T + bw * 0.42, avail = bl - bw * 0.42 - bw * 0.1;
    const sz = Math.min(bw * 0.3, (avail / rows) * 0.78), gapY = avail / rows;
    for (let i = 0; i < cap; i++) {
      const row = Math.floor(i / 2), colX = i % 2 ? bw * 0.2 : -bw * 0.2, cy = top + gapY * (row + 0.5);
      if (i < o.fill) { c.beginPath(); c.arc(colX, cy, sz * 0.5, 0, 7); c.fillStyle = '#fff'; c.fill(); c.lineWidth = Math.max(1, sz * 0.14); c.strokeStyle = shade(base, -0.45); c.stroke(); }
      else { rr(c, colX - sz * 0.45, cy - sz * 0.45, sz * 0.9, sz * 0.9, sz * 0.2); c.fillStyle = 'rgba(0,0,0,.22)'; c.fill(); }
    }
    drawSym(c, col, 0, T + bw * 0.21, bw * 0.1, '#fff', inkDark);
  } else {
    const as = Math.min(bw * 0.3, bl * 0.2);
    const ay = o.lock || o.key || (o.frozen > 0) ? T + bl * 0.3 : T + bl * 0.44;
    arrowPath(c, 0, ay, as); c.fillStyle = '#fff'; c.fill(); c.lineWidth = Math.max(1, bw * 0.04); c.strokeStyle = inkDark; c.stroke();
    drawSym(c, col, 0, T + bl - bw * 0.32, bw * 0.17, '#fff', inkDark);
  }
  if (o.key) { c.save(); c.translate(0, T + bl * 0.64); c.rotate(-rot); drawKey(c, 0, 0, bw * 0.42, o.key); c.restore(); }
  if (o.frozen > 0) {
    rr(c, L, T, bw, bl, r); c.fillStyle = 'rgba(205,238,255,.62)'; c.fill();
    c.strokeStyle = 'rgba(255,255,255,.9)'; c.lineWidth = Math.max(1, bw * 0.04); c.beginPath();
    c.moveTo(L + bw * 0.2, T + bl * 0.2); c.lineTo(L + bw * 0.45, T + bl * 0.35); c.lineTo(L + bw * 0.3, T + bl * 0.55);
    c.moveTo(L + bw * 0.8, T + bl * 0.6); c.lineTo(L + bw * 0.55, T + bl * 0.72); c.stroke();
    c.beginPath(); c.arc(0, 0, bw * 0.3, 0, 7); c.fillStyle = '#0369a1'; c.fill();
    c.fillStyle = '#fff'; c.font = '900 ' + Math.round(bw * 0.36) + 'px system-ui,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.save(); c.rotate(-rot); c.fillText(String(o.frozen), 0, 1); c.restore();
  }
  if (o.lock) { c.save(); c.translate(0, T + bl * 0.66); c.rotate(-rot); drawLock(c, 0, 0, bw * 0.42, o.lock); c.restore(); }
  c.restore();
}
function drawPassenger(c, x, y, s, col, hidden, alpha) {
  if (alpha != null && alpha < 1) { c.save(); c.globalAlpha = alpha; }
  const base = hidden ? '#475569' : PAL()[col];
  c.fillStyle = 'rgba(0,0,0,.22)'; c.beginPath(); c.ellipse(x, y + s * 0.5, s * 0.34, s * 0.11, 0, 0, 7); c.fill();
  rr(c, x - s * 0.3, y - s * 0.08, s * 0.6, s * 0.58, s * 0.24); c.fillStyle = base; c.fill();
  c.lineWidth = Math.max(1, s * 0.06); c.strokeStyle = hidden ? '#1e293b' : shade(base, -0.4); c.stroke();
  c.beginPath(); c.arc(x, y - s * 0.28, s * 0.2, 0, 7); c.fillStyle = hidden ? '#64748b' : shade(base, 0.45); c.fill(); c.stroke();
  if (hidden) { c.fillStyle = '#fff'; c.font = '900 ' + Math.round(s * 0.42) + 'px system-ui,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('?', x, y + s * 0.2); }
  else drawSym(c, col, x, y + s * 0.2, s * 0.13, '#fff', 'rgba(0,0,0,.45)');
  if (alpha != null && alpha < 1) c.restore();
}

// ---------- DOM ----------
const $ = id => document.getElementById(id);
const cv = $('cv'), ctx = cv.getContext('2d'), OV = $('overlay');
let DPR = 1, VW = 0, VH = 0, LAY = null;
const nowS = () => performance.now() / 1000;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, k) => a + (b - a) * k;
const easeIn = k => k * k, easeOut = k => 1 - (1 - k) * (1 - k), easeIO = k => k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
let toastT = 0;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2000); }

// ---------- Game state ----------
const G = { S: null, st: null, lv: null, mode: 'level', num: 1, V: [], walkers: [], parts: [], fx: [], slotFree: [], boardStart: [],
  tBoard: 0, busyUntil: 0, pendingEnd: null, endShown: false, moves: 0, history: [], revealed: new Set(), extraUsed: false,
  liftMode: false, qv: 0, vf: 0, hintId: -1, hintKey: '', active: false, lastFrame: 0, boostersUsed: 0 };
const levelCache = new Map();
function getLevel(n) {
  if (!levelCache.has(n)) levelCache.set(n, n <= HAND_LEVELS.length ? handLevel(n) : generateLevel(n));
  return levelCache.get(n);
}
function todayStr() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
const busy = t => { if (t > G.busyUntil) G.busyUntil = t; };

function beginLevel() {
  const lv = G.lv;
  G.S = compile(lv); G.st = initState(G.S);
  G.moves = 0; G.history = []; G.revealed = new Set(); G.extraUsed = false; G.liftMode = false; G.boostersUsed = 0;
  G.walkers = []; G.parts = []; G.fx = []; G.boardStart = []; G.tBoard = 0; G.busyUntil = 0; G.pendingEnd = null; G.endShown = false;
  G.qv = 0; G.vf = 0; G.hintKey = ''; G.hintId = -1; G.active = true;
  G.slotFree = new Array(G.st.bays.length).fill(0);
  rebuildVisuals(true);
  hideScreen(); layout(); hud();
  setTip(lv.tip || '');
}
// Snap all visuals to the logical state (used at start, after Undo).
function rebuildVisuals(fresh) {
  const S = G.S, st = G.st, occ = occupancy(S, st), now = nowS();
  G.V = S.buses.map(b => ({ phase: 'park' }));
  for (const b of S.buses) {
    const v = G.V[b.id];
    if (!st.rem[b.id]) { v.phase = occ[b.cells[0]] === b.id ? 'park' : 'hidden'; continue; }
    const slot = st.bays.findIndex(x => x && x.id === b.id);
    if (slot < 0) { v.phase = 'gone'; continue; }
    Object.assign(v, { phase: 'out', slot, t0: now - 2, t1: now - 2, tArr: now - 2, tDep: Infinity, fills: new Array(st.bays[slot].fill).fill(-1), exit: null, from: null });
  }
  G.walkers = []; G.tBoard = now; G.busyUntil = now;
  G.slotFree = st.bays.map(b => b ? Infinity : 0);
  G.boardStart = []; for (let i = 0; i < st.qi; i++) G.boardStart[i] = -1;
  G.qv = st.qi; if (fresh) G.vf = st.qi;
}
function hud() {
  const lv = G.lv;
  let name = lv.daily ? 'Daily Challenge' : 'Level ' + G.num;
  if (lv.tier === 'hard') name += '<span class="badge hard">HARD</span>';
  if (lv.tier === 'super') name += '<span class="badge super">SUPER HARD</span>';
  $('lvlName').innerHTML = name;
  $('lvlSub').textContent = lv.moveLimit ? 'Moves ' + G.moves + ' / ' + lv.moveLimit : 'Moves ' + G.moves + '  ·  Best ' + G.S.n;
  $('coinTxt').textContent = SAVE.coins;
  renderBoosters();
}
function setTip(t) { const el = $('tip'); el.textContent = t; el.classList.toggle('show', !!t); requestAnimationFrame(layout); }

// ---------- Layout ----------
function layout() {
  const r = cv.getBoundingClientRect();
  VW = r.width; VH = r.height; DPR = Math.min(2.5, window.devicePixelRatio || 1);
  cv.width = Math.max(1, Math.round(VW * DPR)); cv.height = Math.max(1, Math.round(VH * DPR));
  if (!PATS) makePatterns(ctx);
  if (!G.S) return;
  const S = G.S, pad = 12, bayN = G.st.bays.length;
  // Give the car park whatever is left after the bays and at least three rows of queue.
  const baysH0 = clamp(VH * 0.16, 72, 120), qMin = 2.5 * 30 * 1.18 + 36;
  const parkMax = Math.max(VH * 0.45, VH - baysH0 - qMin - 20);
  const cell = Math.floor(Math.min((VW - pad * 2 - 14) / S.w, (parkMax - 18) / S.h, 64));
  const gridW = cell * S.w, gridH = cell * S.h;
  const gx = Math.round((VW - gridW) / 2), gy = 12;
  const baysY = gy + gridH + 14;
  const baysH = baysH0;
  const slotW = Math.min((VW - pad * 2) / bayN, 96);
  const bx0 = (VW - slotW * bayN) / 2;
  const qy = baysY + baysH + 6, qh = VH - qy - 4;
  const sp = clamp(Math.min(cell * 0.62, (VW - pad * 2) / 11), 22, 40);
  const perRow = Math.max(6, Math.floor((VW - pad * 2 - 16) / sp));
  const rowH = sp * 1.18;
  const rows = Math.max(1, Math.floor((qh - 30) / rowH));
  const qx = (VW - perRow * sp) / 2;
  LAY = { pad, cell, gridW, gridH, gx, gy, baysY, baysH, slotW, bx0, bayN, qx, qy: qy + 8, qh, sp, perRow, rowH, rows };
}
window.addEventListener('resize', () => requestAnimationFrame(layout));
if (window.ResizeObserver) new ResizeObserver(() => layout()).observe(cv);
const cellC = i => [LAY.gx + (i % G.S.w + 0.5) * LAY.cell, LAY.gy + (Math.floor(i / G.S.w) + 0.5) * LAY.cell];
function busGeo(b) {
  const a = cellC(b.cells[0]), z = cellC(b.cells[b.cells.length - 1]);
  return { x: (a[0] + z[0]) / 2, y: (a[1] + z[1]) / 2, w: LAY.cell * 0.78, l: LAY.cell * b.len - LAY.cell * 0.16, rot: ROT[b.dir] };
}
const slotPos = s => [LAY.bx0 + (s + 0.5) * LAY.slotW, LAY.baysY + LAY.baysH * 0.44];
const bayBusW = () => Math.min(LAY.slotW * 0.6, LAY.baysH * 0.4);
const bayBusL = len => LAY.baysH * [0, 0, 0.5, 0.62, 0.74][len];
function queuePos(d) {
  const { qx, qy, sp, perRow, rowH } = LAY;
  const p = i => { const r = Math.floor(i / perRow), ci = i % perRow, col = r % 2 === 0 ? ci : perRow - 1 - ci; return [qx + col * sp + sp / 2, qy + r * rowH + rowH / 2]; };
  if (d <= 0) { const a = p(0); return [a[0] + d * sp, a[1]]; }
  const i = Math.floor(d), f = d - i, a = p(i), b = p(i + 1);
  return [lerp(a[0], b[0], f), lerp(a[1], b[1], f)];
}

// ---------- Moves ----------
function snapshot() {
  return { st: cloneState(G.st), colours: G.S.buses.map(b => b.c), queue: G.S.queue.slice(), moves: G.moves, revealed: [...G.revealed] };
}
function tapBus(id) {
  const S = G.S, st = G.st, occ = occupancy(S, st), b = S.buses[id], v = G.V[id], now = nowS();
  if (G.liftMode) {
    if (freeBay(st) < 0) { toast('No free bay to lift into'); return; }
    G.liftMode = false; SAVE.boosters.lift--; G.boostersUsed++; persist(); AU.play('booster');
    setTip(G.lv.tip || ''); doMove(id, true); return;
  }
  const why = blockReason(S, st, occ, id);
  if (why === 'locked') { v.shake = now; AU.play('deny'); vibe(20); toast('Locked! The bus with key ' + b.lock + ' must leave first'); return; }
  if (why === 'frozen') { v.shake = now; AU.play('deny'); vibe(20); toast('Frozen! ' + (b.frozen - st.exits) + ' more bus' + (b.frozen - st.exits === 1 ? '' : 'es') + ' must leave first'); return; }
  if (freeBay(st) < 0) { v.shake = now; AU.play('deny'); toast('All bays are full'); return; }
  if (why === 'blocked') {
    let k = 0; for (const c of b.path) { if (occ[c] !== -1) break; k++; }
    const blocker = occ[b.path[k]];
    v.bump = { t0: now, dist: k * LAY.cell + LAY.cell * 0.12, k };
    const hitT = now + 0.1 + k * 0.035;
    if (blocker >= 0) G.V[blocker].jiggle = hitT;
    AU.play('bump', hitT - now); setTimeout(() => vibe(30), (hitT - now) * 1000);
    G.moves++; busy(now + 0.6); hud(); checkEnd(); return;
  }
  doMove(id, false);
}
function doMove(id, lift) {
  const S = G.S, st = G.st, b = S.buses[id], v = G.V[id], now = nowS();
  G.history.push(snapshot()); if (G.history.length > 30) G.history.shift();
  const occBefore = occupancy(S, st);
  const ev = [];
  const slot = applyMove(S, st, id, ev);
  if (!lift) G.moves++;
  const geo = busGeo(b), [dx, dy] = DIR_V[b.dir];
  const wasHidden = b.mystery && !G.revealed.has(id);
  G.revealed.add(id);
  let exit, t1;
  if (lift) { exit = [geo.x, geo.y - LAY.cell * 0.7]; t1 = now + 0.28; }
  else {
    const dist = (b.path.length + b.len * 0.5 + 0.8) * LAY.cell;
    exit = [geo.x + dx * dist, geo.y + dy * dist]; t1 = now + 0.08 + dist / (LAY.cell * 16);
  }
  Object.assign(v, { phase: 'out', lift, t0: now, t1, exit, geo, slot, fills: [], tDep: Infinity, wasHidden, bump: null });
  v.tArr = Math.max(t1 + 0.38, G.slotFree[slot] + 0.05);
  G.slotFree[slot] = Infinity;
  busy(v.tArr + 0.2);
  AU.play(lift ? 'booster' : 'go'); AU.play('arrive', v.tArr - now);
  // reveal mystery neighbours
  for (const c of b.cells) {
    const x = c % S.w, y = Math.floor(c / S.w);
    for (const [ax, ay] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + ax, ny = y + ay; if (nx < 0 || ny < 0 || nx >= S.w || ny >= S.h) continue;
      const nid = occBefore[ny * S.w + nx];
      if (nid >= 0 && nid !== id && S.buses[nid].mystery && !G.revealed.has(nid)) { G.revealed.add(nid); G.V[nid].revealT = now + 0.1; }
    }
  }
  // thaw / unlock feedback
  for (const o of S.buses) {
    if (st.rem[o.id]) continue;
    if (o.frozen && st.exits === o.frozen) { AU.play('crack', 0.15); G.V[o.id].pulse = now; }
    if (o.lock && b.key === o.lock) { AU.play('unlock', 0.2); G.V[o.id].pulse = now; }
  }
  scheduleEvents(ev, now);
  spawnTunnelVisuals(now);
  hud(); checkEnd();
}
function spawnTunnelVisuals(now) {
  const occ = occupancy(G.S, G.st);
  for (const b of G.S.buses) {
    const v = G.V[b.id];
    if (v.phase === 'hidden' && occ[b.cells[0]] === b.id) { v.phase = 'park'; v.spawnT = now + 0.25; busy(now + 0.7); }
  }
}
function scheduleEvents(ev, now) {
  for (const e of ev) {
    if (e.t === 'board') {
      const v = G.V[e.id];
      const start = Math.max(now, G.tBoard, v.tArr);
      G.tBoard = start + (start - now > 1 ? 0.03 : 0.06); // catch up when the player taps quickly
      const end = start + 0.3;
      v.fills.push(end);
      G.walkers.push({ c: e.c, qi: e.qi, slot: e.slot, id: e.id, t0: start, t1: end, hidden: G.lv.hidden.includes(e.qi) });
      G.boardStart[e.qi] = start;
      AU.play('board', end - now); busy(end);
    } else if (e.t === 'depart') {
      const v = G.V[e.id];
      const last = v.fills.length ? v.fills[v.fills.length - 1] : v.tArr;
      v.tDep = last + 0.22;
      G.slotFree[e.slot] = v.tDep + 0.4;
      AU.play('depart', v.tDep - now); busy(v.tDep + 0.7);
      G.fx.push({ t: v.tDep, slot: e.slot, c: G.S.buses[e.id].c });
    }
  }
}
function checkEnd() {
  const S = G.S, st = G.st;
  let type = null;
  if (isWin(S, st)) type = 'win';
  else if (G.lv.moveLimit && G.moves >= G.lv.moveLimit) type = 'moves';
  else if (!legalMoves(S, st).length) type = 'jam';
  G.pendingEnd = type;
  if (!type) G.endShown = false;
}

// ---------- Boosters ----------
const BOOST = {
  bay: { name: 'Extra Bay', desc: 'Adds one more boarding bay for the rest of this level.' },
  shuffle: { name: 'Shuffle', desc: 'Swaps the colours of buses still in the car park, keeping the level solvable.' },
  lift: { name: 'Lift Out', desc: 'Pick any bus and lift it straight to a bay, ignoring arrows and blockers.' },
  sort: { name: 'Sort Queue', desc: 'Reorders the next 10 passengers to suit the buses in the bays.' },
  undo: { name: 'Undo', desc: 'Reverses your last bus move, if nobody has boarded since.' },
};
const ICONS = {
  bay: '<svg viewBox="0 0 32 32"><rect x="4" y="6" width="17" height="21" rx="3" fill="#3b82f6"/><text x="12.5" y="22" font-size="14" font-weight="900" text-anchor="middle" fill="#fff" font-family="system-ui">P</text><circle cx="24" cy="10" r="7" fill="#22c55e"/><path d="M24 6.5v7M20.5 10h7" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/></svg>',
  shuffle: '<svg viewBox="0 0 32 32"><path d="M4 9h6c6 0 8 14 14 14h4M4 23h6c2.5 0 4-2.5 5.5-5.5M18 10.5C19.5 9.5 21 9 24 9h4" fill="none" stroke="#a855f7" stroke-width="3" stroke-linecap="round"/><path d="M25 5l4 4-4 4M25 19l4 4-4 4" fill="none" stroke="#a855f7" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  lift: '<svg viewBox="0 0 32 32"><path d="M16 3v9" stroke="#64748b" stroke-width="2.5"/><path d="M11 12h10" stroke="#64748b" stroke-width="2.5" stroke-linecap="round"/><rect x="8" y="14" width="16" height="13" rx="3" fill="#f97316"/><rect x="10.5" y="16" width="11" height="4" rx="1" fill="#2b3a4a"/><path d="M16 21.5v4M13.5 23l2.5-2.5 2.5 2.5" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round"/></svg>',
  sort: '<svg viewBox="0 0 32 32"><circle cx="7" cy="22" r="4" fill="#ef4444"/><circle cx="16" cy="22" r="4" fill="#ef4444"/><circle cx="25" cy="22" r="4" fill="#3b82f6"/><path d="M6 11h18M19 6l5 5-5 5" fill="none" stroke="#16a34a" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  undo: '<svg viewBox="0 0 32 32"><path d="M10 12h11a6 6 0 010 12h-7" fill="none" stroke="#0ea5e9" stroke-width="3.2" stroke-linecap="round"/><path d="M14 6l-6 6 6 6" fill="none" stroke="#0ea5e9" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};
function renderBoosters() {
  const el = $('boosters');
  el.innerHTML = BOOSTER_KEYS.map(k => {
    const n = SAVE.boosters[k] || 0, off = (k === 'bay' && G.extraUsed) || (k === 'undo' && !canUndo());
    return '<button class="bst' + (off ? ' off' : '') + (k === 'lift' && G.liftMode ? ' active' : '') + '" data-b="' + k + '" aria-label="' + BOOST[k].name + ', ' + n + ' left">' +
      ICONS[k] + '<span>' + BOOST[k].name + '</span><span class="cnt' + (n ? '' : ' buy') + '">' + (n || '+') + '</span></button>';
  }).join('');
}
$('boosters').addEventListener('click', e => { const b = e.target.closest('[data-b]'); if (b) { AU.init(); useBooster(b.dataset.b, false); } });
function canUndo() { const h = G.history[G.history.length - 1]; return !!(G.active && h && h.st.qi === G.st.qi && nowS() >= G.busyUntil - 0.05); }
function useBooster(k, fromEnd) {
  if (!G.active) return;
  if (G.pendingEnd === 'win' || (G.endShown && !fromEnd)) return;
  if (G.liftMode) { G.liftMode = false; setTip(G.lv.tip || ''); renderBoosters(); if (k === 'lift') return; }
  if (!(SAVE.boosters[k] > 0)) { offerBuy(k, fromEnd); return; }
  const res = runBooster(k);
  if (res === true) {
    SAVE.boosters[k]--; G.boostersUsed++; persist(); AU.play('booster'); vibe(15);
    if (fromEnd) { G.endShown = false; hideScreen(); }
    checkEnd(); hud();
  } else if (res === 'pending') {
    if (fromEnd) { G.endShown = false; hideScreen(); }
    renderBoosters();
  }
}
function runBooster(k) {
  const S = G.S, st = G.st, now = nowS();
  if (k === 'bay') {
    if (G.extraUsed) { toast('Extra Bay already added'); return false; }
    st.bays.push(null); G.slotFree.push(0); G.extraUsed = true; layout(); toast('Extra bay opened!');
    return true;
  }
  if (k === 'undo') {
    const h = G.history[G.history.length - 1];
    if (!h) { toast('Nothing to undo'); return false; }
    if (h.st.qi !== st.qi) { toast('Can\'t undo: passengers have boarded since'); return false; }
    if (now < G.busyUntil - 0.05) { toast('Wait for the bus to park'); return false; }
    G.history.pop();
    const bays = st.bays.length;
    G.st = h.st; while (G.st.bays.length < bays) G.st.bays.push(null);
    S.buses.forEach((b, i) => { b.c = h.colours[i]; }); S.queue = h.queue; G.moves = h.moves; G.revealed = new Set(h.revealed);
    rebuildVisuals(false); G.pendingEnd = null;
    return true;
  }
  if (k === 'lift') {
    if (freeBay(st) < 0) { toast('No free bay to lift into'); return false; }
    G.liftMode = true; setTip('Lift Out: tap any bus in the car park. Tap the button again to cancel.');
    return 'pending';
  }
  if (k === 'sort') {
    const seg = S.queue.slice(st.qi, st.qi + 10);
    const need = new Array(8).fill(0);
    for (const b of st.bays) if (b) need[b.c] += b.cap - b.fill;
    const a = [], rest = [];
    for (const c of seg) { if (need[c] > 0) { a.push(c); need[c]--; } else rest.push(c); }
    const out = a.concat(rest);
    if (out.join() === seg.join()) { toast(a.length ? 'The queue is already in the best order' : 'Nobody in the next 10 matches the bays'); return false; }
    S.queue.splice(st.qi, seg.length, ...out);
    const ev = []; boardAll(S, st, ev); scheduleEvents(ev, now);
    return true;
  }
  if (k === 'shuffle') {
    const ids = S.buses.filter(b => !st.rem[b.id]).map(b => b.id);
    if (ids.length < 2) { toast('Not enough buses to shuffle'); return false; }
    const groups = {};
    for (const id of ids) (groups[S.buses[id].cap] = groups[S.buses[id].cap] || []).push(id);
    const orig = S.buses.map(b => b.c);
    for (let attempt = 0; attempt < 40; attempt++) {
      let changed = false;
      for (const g of Object.values(groups)) {
        const cols = g.map(id => S.buses[id].c);
        for (let i = cols.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [cols[i], cols[j]] = [cols[j], cols[i]]; }
        g.forEach((id, i) => { if (S.buses[id].c !== cols[i]) changed = true; S.buses[id].c = cols[i]; });
      }
      if (changed && makeSolver(S, 20000).solvable(st) === true) {
        for (const id of ids) if (S.buses[id].c !== orig[id]) { G.V[id].pulse = now; burst(busGeo(S.buses[id]).x, busGeo(S.buses[id]).y, S.buses[id].c, 6); }
        toast('Shuffled!'); return true;
      }
      S.buses.forEach((b, i) => { b.c = orig[i]; });
    }
    toast('No shuffle would help right now'); return false;
  }
  return false;
}
function offerBuy(k, fromEnd) {
  const back = fromEnd ? 'showEndAgain' : 'closeOv';
  const enough = SAVE.coins >= BOOSTER_PRICE;
  showOv('<div class="card"><div class="item" style="justify-content:center;background:none"><div class="ic">' + ICONS[k] + '</div></div><h2>' + BOOST[k].name + '</h2><p>' + BOOST[k].desc +
    '</p><p>You have none left. ' + (enough ? 'Buy one for ' + BOOSTER_PRICE + ' coins?' : 'You need ' + BOOSTER_PRICE + ' coins (you have ' + SAVE.coins + '). Win levels to earn more.') + '</p>' +
    (enough ? '<button class="btn gold" data-act="buyUse" data-arg="' + k + (fromEnd ? ':end' : '') + '"><span class="coin"></span> Buy and use (' + BOOSTER_PRICE + ')</button>' : '') +
    '<button class="btn" data-act="' + back + '">Cancel</button></div>');
}

// ---------- Input ----------
cv.addEventListener('pointerdown', e => {
  AU.init();
  if (!G.active || !LAY || G.endShown || OV.classList.contains('show')) return;
  const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  const cx = Math.floor((x - LAY.gx) / LAY.cell), cy = Math.floor((y - LAY.gy) / LAY.cell);
  if (cx < 0 || cy < 0 || cx >= G.S.w || cy >= G.S.h) return;
  const occ = occupancy(G.S, G.st);
  let id = occ[cy * G.S.w + cx];
  if (id < 0) { // forgiving taps: nearest bus touching this cell's edge
    let best = 1e9;
    for (const b of G.S.buses) { if (G.V[b.id].phase !== 'park') continue; const g = busGeo(b); const d = Math.hypot(g.x - x, g.y - y) - LAY.cell * b.len * 0.4; if (d < LAY.cell * 0.35 && d < best) { best = d; id = b.id; } }
  }
  if (id >= 0 && G.V[id].phase === 'park') { AU.play('click'); tapBus(id); }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && G.active && !OV.classList.contains('show')) ACT.pause();
  if ((e.key === 'z' || e.key === 'u') && G.active && !OV.classList.contains('show')) useBooster('undo', false);
});

// ---------- Particles ----------
function burst(x, y, c, n) {
  for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, s = 60 + Math.random() * 160; G.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 80, life: 0.7 + Math.random() * 0.4, t: 0, c, r: 2 + Math.random() * 3 }); }
}

// ---------- Render loop ----------
function frame() {
  requestAnimationFrame(frame);
  const now = nowS(), dt = Math.min(0.05, now - (G.lastFrame || now)); G.lastFrame = now;
  if (!VW) layout();
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const T = TH();
  ctx.fillStyle = T.bg; ctx.fillRect(0, 0, VW, VH);
  if (!G.active || !G.S || !LAY) return;
  while (G.qv < G.S.queue.length && G.boardStart[G.qv] !== undefined && G.boardStart[G.qv] <= now) G.qv++;
  G.vf += (G.qv - G.vf) * Math.min(1, dt * 10);
  if (Math.abs(G.qv - G.vf) < 0.002) G.vf = G.qv;
  for (let i = G.fx.length - 1; i >= 0; i--) { const f = G.fx[i]; if (now >= f.t) { const p = slotPos(f.slot); burst(p[0], p[1], f.c, 14); G.fx.splice(i, 1); } }
  drawPark(now, T); drawBays(now, T); drawPlatform(now, T); drawOut(now); drawWalkers(now); drawParts(dt); drawHint(now);
  if (G.pendingEnd && !G.endShown && now >= G.busyUntil + 0.35) showEnd();
}
function drawPark(now, T) {
  const { gx, gy, cell, gridW, gridH } = LAY, S = G.S, c = ctx;
  c.fillStyle = T.kerb; rr(c, gx - 7, gy - 7, gridW + 14, gridH + 14, 14); c.fill();
  c.fillStyle = T.park; rr(c, gx - 2, gy - 2, gridW + 4, gridH + 4, 9); c.fill();
  c.strokeStyle = T.line; c.lineWidth = 1; c.setLineDash([4, 5]); c.beginPath();
  for (let x = 1; x < S.w; x++) { c.moveTo(gx + x * cell, gy + 4); c.lineTo(gx + x * cell, gy + gridH - 4); }
  for (let y = 1; y < S.h; y++) { c.moveTo(gx + 4, gy + y * cell); c.lineTo(gx + gridW - 4, gy + y * cell); }
  c.stroke(); c.setLineDash([]);
  for (let i = 0; i < S.N; i++) if (S.wall[i] === 1) { const [x, y] = cellC(i); drawCone(c, x, y, cell * 0.8); }
  const occ = occupancy(S, G.st);
  for (const t of S.tunnels) drawTunnel(t, occ, now);
  if (G.liftMode) { c.fillStyle = 'rgba(253,224,71,.12)'; rr(c, gx - 2, gy - 2, gridW + 4, gridH + 4, 9); c.fill(); }
  for (const b of S.buses) {
    const v = G.V[b.id];
    if (v.phase !== 'park') continue;
    const g = busGeo(b); let x = g.x, y = g.y, alpha = 1, sx = 1, sc = 1;
    const [dx, dy] = DIR_V[b.dir];
    if (v.bump) {
      const t = now - v.bump.t0, fw = 0.1 + v.bump.k * 0.035, back = 0.22;
      let off = 0;
      if (t < fw) off = easeIn(t / fw) * v.bump.dist; else if (t < fw + back) off = (1 - easeOut((t - fw) / back)) * v.bump.dist; else { v.bump = null; v.shake = now; }
      x += dx * off; y += dy * off;
    }
    if (v.shake && now - v.shake < 0.35) { const k = (now - v.shake) / 0.35, a = Math.sin(k * Math.PI * 7) * (1 - k) * cell * 0.07; x += -dy * a; y += dx * a; }
    if (v.jiggle && now > v.jiggle && now - v.jiggle < 0.25) { const k = (now - v.jiggle) / 0.25; const a = Math.sin(k * Math.PI * 5) * (1 - k) * cell * 0.05; x += a; y += a * 0.5; }
    if (v.spawnT) {
      const k = clamp((now - v.spawnT) / 0.35, 0, 1);
      if (k < 1) { const t = S.tunnels[b.tunnel], tc = cellC(t.cell); x = lerp(tc[0], g.x, easeOut(k)); y = lerp(tc[1], g.y, easeOut(k)); alpha = k; }
    }
    if (v.revealT && now - v.revealT < 0.35) { const k = (now - v.revealT) / 0.35; sx = Math.abs(Math.cos(k * Math.PI)) || 0.02; }
    if (v.pulse && now - v.pulse < 0.5) sc = 1 + Math.sin((now - v.pulse) / 0.5 * Math.PI) * 0.12;
    const hidden = b.mystery && (!G.revealed.has(b.id) || (v.revealT && now < v.revealT + 0.175));
    const locked = b.lock && !G.st.rem[S.keyOf[b.lock]] ? b.lock : 0;
    const frozen = b.frozen ? Math.max(0, b.frozen - G.st.exits) : 0;
    drawBus(c, x, y, g.w, g.l, g.rot, b.c, { mystery: hidden, lock: locked, key: b.key, frozen, alpha, sx, scale: sc, glow: G.liftMode });
  }
}
function drawTunnel(t, occ, now) {
  const c = ctx, cell = LAY.cell, [x, y] = cellC(t.cell);
  c.save(); c.translate(x, y); c.rotate(ROT[t.dir]);
  c.fillStyle = '#3f3f46'; rr(c, -cell * 0.46, -cell * 0.46, cell * 0.92, cell * 0.92, cell * 0.14); c.fill();
  c.fillStyle = '#0b0b0f'; c.beginPath(); c.moveTo(-cell * 0.34, cell * 0.46); c.lineTo(-cell * 0.34, -cell * 0.05); c.arc(0, -cell * 0.05, cell * 0.34, Math.PI, 0); c.lineTo(cell * 0.34, cell * 0.46); c.closePath(); c.fill();
  c.strokeStyle = '#a1a1aa'; c.lineWidth = cell * 0.06; c.stroke();
  c.restore();
  const waiting = t.ids.filter(id => !G.st.rem[id] && occ[G.S.buses[id].cells[0]] !== id);
  if (waiting.length) {
    const nb = G.S.buses[waiting[0]], r = cell * 0.24;
    const bx = x + cell * 0.3, by = y - cell * 0.32;
    c.fillStyle = '#fff'; c.beginPath(); c.arc(bx, by, r, 0, 7); c.fill(); c.strokeStyle = '#1f2937'; c.lineWidth = 1.5; c.stroke();
    drawSym(c, nb.c, bx, by, r * 0.62, PAL()[nb.c], 'rgba(0,0,0,.5)');
    c.fillStyle = '#fff'; c.font = '900 ' + Math.round(cell * 0.24) + 'px system-ui,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineWidth = 3; c.strokeStyle = '#111'; c.strokeText('×' + waiting.length, x - cell * 0.1, y + cell * 0.26); c.fillText('×' + waiting.length, x - cell * 0.1, y + cell * 0.26);
  }
}
function drawBays(now, T) {
  const c = ctx, { baysY, baysH, slotW, bx0 } = LAY, n = G.st.bays.length;
  c.fillStyle = T.bay; rr(c, bx0 - 6, baysY, slotW * n + 12, baysH, 12); c.fill();
  for (let s = 0; s < n; s++) {
    const x = bx0 + s * slotW;
    c.strokeStyle = s >= G.lv.bays ? '#22c55e' : T.bayLine; c.lineWidth = 2.5; c.setLineDash(s >= G.lv.bays ? [6, 4] : []);
    c.beginPath(); c.moveTo(x + 4, baysY + 6); c.lineTo(x + 4, baysY + baysH - 6); if (s === n - 1) { c.moveTo(x + slotW - 4, baysY + 6); c.lineTo(x + slotW - 4, baysY + baysH - 6); } c.stroke();
    c.setLineDash([]);
  }
}
function drawPlatform(now, T) {
  const c = ctx, { qy, qh, sp, perRow, rows } = LAY;
  const top = qy - 8;
  c.fillStyle = T.plat; c.fillRect(0, top, VW, VH - top);
  c.fillStyle = T.tile; for (let x = 0; x < VW; x += 28) c.fillRect(x, top, 1, VH - top);
  c.fillStyle = T.edge; c.fillRect(0, top, VW, 5);
  const Q = G.S.queue, visible = perRow * rows;
  const start = G.qv, end = Math.min(Q.length, start + visible + 1);
  for (let i = end - 1; i >= start; i--) {
    const d = i - G.vf; if (d > visible - 0.5) continue;
    const [x, y] = queuePos(d);
    const hidden = G.lv.hidden.includes(i) && i - G.qv >= 3;
    drawPassenger(c, x, y, sp * 0.95, Q[i], hidden, d > visible - 1.5 ? clamp(visible - 0.5 - d, 0, 1) : 1);
  }
  const more = Q.length - start - visible;
  c.fillStyle = T.text; c.font = '800 13px system-ui,sans-serif'; c.textAlign = 'right'; c.textBaseline = 'bottom';
  c.fillText((Q.length - G.qv) + ' waiting' + (more > 0 ? ' (+' + more + ' more)' : ''), VW - 10, VH - 4);
  // front passenger bubble when the queue is stuck
  if (G.qv < Q.length && G.qv >= G.st.qi && now > G.busyUntil) {
    const [x, y] = queuePos(G.qv - G.vf), s = sp * 0.95, col = Q[G.qv];
    const bob = Math.sin(now * 4) * 2, bx = x + s * 0.55, by = y - s * 0.95 + bob;
    c.fillStyle = '#fff'; c.beginPath(); c.arc(bx, by, s * 0.34, 0, 7); c.fill(); c.beginPath(); c.moveTo(bx - s * 0.2, by + s * 0.22); c.lineTo(bx - s * 0.42, by + s * 0.5); c.lineTo(bx - s * 0.02, by + s * 0.3); c.fill();
    c.strokeStyle = 'rgba(0,0,0,.25)'; c.lineWidth = 1; c.beginPath(); c.arc(bx, by, s * 0.34, 0, 7); c.stroke();
    drawSym(c, col, bx, by, s * 0.19, PAL()[col], 'rgba(0,0,0,.5)');
  }
}
function drawOut(now) {
  const S = G.S, c = ctx;
  for (const b of S.buses) {
    const v = G.V[b.id];
    if (v.phase !== 'out' || now > v.tDep + 0.65) continue;
    const bay = slotPos(v.slot), bw = bayBusW(), bl = bayBusL(b.len);
    let x, y, rot, w, l, alpha = 1, sc = 1, seats = false;
    const fill = v.fills.filter(t => t <= now).length;
    if (now < v.t1) {
      const k = clamp((now - v.t0) / (v.t1 - v.t0), 0, 1), g = v.geo;
      w = g.w; l = g.l; rot = g.rot;
      if (v.lift) { x = g.x; y = lerp(g.y, v.exit[1], easeOut(k)); sc = 1 + 0.18 * k; }
      else { x = lerp(g.x, v.exit[0], easeIn(k)); y = lerp(g.y, v.exit[1], easeIn(k)); if (b.dir !== 'D') alpha = clamp((1 - k) / 0.35, 0, 1); }
    } else if (now < v.tArr) {
      const k = easeIO(clamp((now - v.t1) / (v.tArr - v.t1), 0, 1)), g = v.geo, [sx, sy] = v.exit;
      if (v.lift || b.dir === 'D') {
        const cx2 = v.lift ? (sx + bay[0]) / 2 : sx, cy2 = v.lift ? sy - LAY.cell : (sy + bay[1]) / 2;
        x = (1 - k) * (1 - k) * sx + 2 * (1 - k) * k * cx2 + k * k * bay[0];
        y = (1 - k) * (1 - k) * sy + 2 * (1 - k) * k * cy2 + k * k * bay[1];
        let r0 = g.rot; while (r0 > Math.PI) r0 -= Math.PI * 2;
        rot = lerp(r0, 0, k); w = lerp(g.w, bw, k); l = lerp(g.l, bl, k);
        if (v.lift) sc = 1.18 - 0.18 * k;
      } else {
        // the bus has left the car park; it comes round and drives into the bay from the nearer side
        const fromLeft = sx < LAY.gx + LAY.gridW / 2, startX = fromLeft ? -bl : VW + bl;
        const ke = easeOut(clamp((now - v.t1) / (v.tArr - v.t1), 0, 1));
        x = lerp(startX, bay[0], ke); y = bay[1] - Math.sin(ke * Math.PI) * LAY.baysH * 0.08;
        rot = lerp(fromLeft ? Math.PI / 2 : -Math.PI / 2, 0, easeIO(clamp((ke - 0.55) / 0.45, 0, 1)));
        w = bw; l = bl;
      }
      seats = k > 0.75;
    } else if (now < v.tDep) {
      x = bay[0]; y = bay[1]; rot = 0; w = bw; l = bl; seats = true;
      const ta = now - v.tArr; if (ta < 0.3) y -= Math.sin(ta / 0.3 * Math.PI) * 5;
      if (v.fills.length && now - v.fills[v.fills.length - 1] < 0.15 && fill > 0) sc = 1.04;
    } else {
      const k = clamp((now - v.tDep) / 0.6, 0, 1);
      x = bay[0]; rot = 0; w = bw; l = bl; seats = true;
      y = bay[1] - easeIn(k) * LAY.baysH * 0.4;
      sc = k < 0.25 ? 1 + k * 0.5 : (1.125 * (1 - (k - 0.25) / 0.75)); alpha = 1 - easeIn(k);
    }
    drawBus(c, x, y, w, l, rot, b.c, { seats, fill, cap: b.cap, alpha, scale: sc, mystery: false });
    if (now >= v.tArr && now < v.tDep) {
      c.fillStyle = '#fff'; c.font = '800 ' + Math.round(clamp(LAY.slotW * 0.17, 10, 14)) + 'px system-ui,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'top';
      c.fillText(fill + '/' + b.cap, bay[0], LAY.baysY + LAY.baysH - 15);
    }
  }
}
function drawWalkers(now) {
  const c = ctx, s = LAY.sp * 0.95;
  G.walkers = G.walkers.filter(w => now <= w.t1);
  for (const w of G.walkers) {
    if (now < w.t0) continue;
    const k = clamp((now - w.t0) / (w.t1 - w.t0), 0, 1);
    const [fx, fy] = queuePos(w.qi - G.vf), [tx, ty] = slotPos(w.slot);
    const x = lerp(fx, tx, easeIO(k)), y = lerp(fy, ty + LAY.baysH * 0.1, easeIO(k)) - Math.sin(k * Math.PI) * s * 0.9;
    drawPassenger(c, x, y, s * (1 - 0.35 * k), w.c, false, k > 0.85 ? (1 - k) / 0.15 : 1);
  }
}
function drawParts(dt) {
  const c = ctx;
  for (const p of G.parts) { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 420 * dt; }
  G.parts = G.parts.filter(p => p.t < p.life);
  for (const p of G.parts) { c.globalAlpha = 1 - p.t / p.life; c.fillStyle = PAL()[p.c]; c.fillRect(p.x - p.r, p.y - p.r, p.r * 2, p.r * 2); }
  c.globalAlpha = 1;
}
function drawHint(now) {
  if (!G.lv.hints || G.pendingEnd || G.liftMode || now < G.busyUntil) return;
  const k = stateKey(G.st);
  if (k !== G.hintKey) { G.hintKey = k; const m = makeSolver(G.S, 20000).firstMove(G.st); G.hintId = m == null ? -1 : m; }
  if (G.hintId < 0 || G.V[G.hintId].phase !== 'park') return;
  const g = busGeo(G.S.buses[G.hintId]), c = ctx, p = (Math.sin(now * 5) + 1) / 2;
  c.save(); c.translate(g.x, g.y); c.rotate(g.rot);
  c.strokeStyle = 'rgba(253,224,71,' + (0.55 + 0.45 * p) + ')'; c.lineWidth = 4;
  rr(c, -g.w / 2 - 5 - p * 3, -g.l / 2 - 5 - p * 3, g.w + 10 + p * 6, g.l + 10 + p * 6, 12); c.stroke();
  c.restore();
  const hx = g.x + LAY.cell * 0.35, hy = g.y + LAY.cell * 0.35 + p * 6;
  c.fillStyle = '#fff'; c.strokeStyle = '#1f2937'; c.lineWidth = 2;
  c.beginPath(); c.arc(hx, hy, LAY.cell * 0.16, 0, 7); c.fill(); c.stroke();
  c.beginPath(); c.arc(hx, hy, LAY.cell * 0.16 + 4 + p * 6, 0, 7); c.strokeStyle = 'rgba(255,255,255,' + (1 - p) + ')'; c.stroke();
}

// ---------- End of level ----------
function starsFor(moves, min) { return moves <= min ? 3 : moves <= min + Math.max(2, Math.ceil(min * 0.2)) ? 2 : 1; }
function showEnd() {
  G.endShown = true;
  const type = G.pendingEnd;
  if (type === 'win') return onWin();
  AU.play('jam'); vibe([40, 60, 40]);
  if (type === 'moves') {
    showOv('<div class="card"><h2>Out of moves!</h2><p>This level allows ' + G.lv.moveLimit + ' moves, and bumps count too. Have another go.</p>' +
      '<button class="btn primary" data-act="retry">Retry</button><button class="btn" data-act="map">Level map</button></div>');
    return;
  }
  const full = freeBay(G.st) < 0;
  const opts = [];
  const add = (k, why) => { const n = SAVE.boosters[k] || 0; opts.push('<button class="btn' + (n ? ' primary' : ' gold') + '" data-act="endBoost" data-arg="' + k + '">' + BOOST[k].name + (n ? ' (' + n + ' left)' : ' · ' + BOOSTER_PRICE + ' coins') + '<div style="font-size:12px;font-weight:600;opacity:.85">' + why + '</div></button>'); };
  if (!G.extraUsed) add('bay', 'Open one more bay');
  if (canUndo()) add('undo', 'Take back your last move');
  add('sort', 'Bring matching passengers forward');
  if (!full) { add('lift', 'Lift any bus out'); add('shuffle', 'Change the car park colours'); }
  showOv('<div class="card"><h2>Traffic Jam!</h2><p>' + (full ? 'Every bay is full and the front passenger has no matching bus.' : 'No bus can drive out right now.') + '</p>' +
    opts.join('') + '<button class="btn" data-act="retry">Retry level</button><button class="btn" data-act="map">Level map</button></div>');
}
function onWin() {
  const lv = G.lv, min = G.S.n, stars = starsFor(G.moves, min);
  AU.play('win'); vibe([30, 40, 60]);
  for (let i = 0; i < 4; i++) setTimeout(() => burst(VW * (0.2 + Math.random() * 0.6), VH * 0.3, Math.floor(Math.random() * 8), 18), i * 180);
  let coins = 0; const rewards = [];
  if (lv.daily) {
    if (!SAVE.daily[lv.daily]) { SAVE.daily[lv.daily] = stars; coins = 30; }
  } else {
    const n = G.num, prev = SAVE.stars[n] || 0, mult = lv.tier === 'super' ? 3 : lv.tier === 'hard' ? 2 : 1;
    if (!prev) {
      coins = (10 + 5 * stars) * mult;
      let gifts = lv.tier === 'super' ? 2 : lv.tier === 'hard' ? 1 : n % 5 === 0 ? 1 : 0;
      const rng = mulberry32(hashStr('reward:' + n));
      while (gifts-- > 0) { const k = BOOSTER_KEYS[Math.floor(rng() * BOOSTER_KEYS.length)]; SAVE.boosters[k]++; rewards.push(BOOST[k].name); }
    } else if (stars > prev) coins = 5 * (stars - prev);
    SAVE.stars[n] = Math.max(prev, stars);
    SAVE.unlocked = Math.max(SAVE.unlocked, n + 1);
  }
  SAVE.coins += coins; persist(); if (coins) AU.play('coin', 0.6);
  const starSvg = (on, i) => '<svg viewBox="0 0 24 24" class="' + (on ? 'on' : '') + '" style="animation-delay:' + (0.15 + i * 0.2) + 's"><path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4 6.1 20.5l1.2-6.5L2.5 9.4l6.6-.9z" fill="' + (on ? '#fbbf24' : '#cbd5e1') + '" stroke="' + (on ? '#b45309' : '#94a3b8') + '" stroke-width="1.2"/></svg>';
  const over = G.moves - min;
  showOv('<div class="card"><h2>' + (lv.daily ? 'Daily challenge done!' : 'Level ' + G.num + ' cleared!') + '</h2>' +
    '<div class="stars">' + [0, 1, 2].map(i => starSvg(i < stars, i)).join('') + '</div>' +
    '<div class="stat"><span>Moves</span><b>' + G.moves + '</b></div><div class="stat"><span>Fewest possible</span><b>' + min + '</b></div>' +
    (over > 0 ? '<p>' + over + ' bump' + (over === 1 ? '' : 's') + ' cost you. Three stars means no wasted taps.</p>' : '<p>Perfect, not a single wasted tap!</p>') +
    (coins ? '<div class="reward"><span class="coin"></span> +' + coins + '</div>' : '<p>No new coins this time.</p>') +
    (rewards.length ? '<p>Bonus booster' + (rewards.length > 1 ? 's' : '') + ': <b>' + rewards.join(', ') + '</b></p>' : '') +
    (lv.daily ? '<button class="btn primary" data-act="home">Done</button>' :
      '<button class="btn primary" data-act="next">Next level</button><div class="row"><button class="btn" data-act="retry">Replay</button><button class="btn" data-act="map">Levels</button></div>') + '</div>');
  hud();
  if (!lv.daily) setTimeout(() => { try { getLevel(G.num + 1); } catch (e) { /* generated on demand later */ } }, 900);
}

// ---------- Screens ----------
function showOv(html, full) { OV.innerHTML = html; OV.className = 'show' + (full ? ' full' : ''); }
function hideScreen() { OV.className = ''; OV.innerHTML = ''; }
const INTROS = {
  basics: ['How to play', 'Tap a bus to drive it out of the car park the way its arrow points. It parks in a boarding bay and passengers of the same colour hop on. Board everyone to win!'],
  sizes: ['Bus sizes', 'Buses come in three sizes: small with 4 seats, medium with 6 and large with 10.'],
  barrier: ['Barriers', 'Cones never move. Buses can\'t drive through them, so plan a different order.'],
  mystery: ['Mystery buses', 'Grey buses hide their colour. It is revealed when a bus next to them drives away.'],
  lock: ['Locked buses', 'A padlocked bus can\'t move until the bus carrying the matching numbered key has left the car park.'],
  frozen: ['Frozen buses', 'Ice holds this bus in place. The number shows how many other buses must leave before it thaws.'],
  tunnel: ['Tunnels', 'A tunnel sends out a new bus whenever the space in front of it is clear. The bubble shows the colour coming next.'],
  bays4: ['Fewer bays', 'This level only has 4 boarding bays. Use them wisely!'],
  mysteryPass: ['Mystery passengers', 'Some passengers are hidden until they reach the front three places in the queue.'],
  moveLimit: ['Move limit', 'This level has a move limit. Every tap counts, including bumps!'],
  hard: ['Hard level', 'Red-badge levels need most of your bays at once. Think ahead! Bigger coin reward and a bonus booster.'],
  super: ['Super Hard level', 'These need every single bay and careful planning. Triple coins and two bonus boosters!'],
};
function featuresOf(lv) {
  const f = [];
  if (lv.number === 1) f.push('basics');
  if (new Set(lv.buses.map(b => b.len)).size > 1) f.push('sizes');
  if (lv.barriers.length) f.push('barrier');
  if (lv.buses.some(b => b.mystery)) f.push('mystery');
  if (lv.buses.some(b => b.lock)) f.push('lock');
  if (lv.buses.some(b => b.frozen)) f.push('frozen');
  if (lv.tunnels.length) f.push('tunnel');
  if (lv.bays < 5) f.push('bays4');
  if (lv.hidden.length) f.push('mysteryPass');
  if (lv.moveLimit) f.push('moveLimit');
  if (lv.tier === 'hard') f.push('hard');
  if (lv.tier === 'super') f.push('super');
  return f.filter(k => !SAVE.seen[k]);
}
function introArt(cvs, key) {
  const d = Math.min(2, window.devicePixelRatio || 1), W = 300, H = 150; cvs.width = W * d; cvs.height = H * d;
  const c = cvs.getContext('2d'); c.scale(d, d); if (!PATS) makePatterns(c);
  const T = TH(); c.fillStyle = T.park; rr(c, 0, 0, W, H, 14); c.fill();
  const bus = (x, y, len, rot, col, o) => drawBus(c, x, y, 36, 46 * len - 8, rot, col, o);
  c.fillStyle = '#fff'; c.font = '800 13px system-ui,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  switch (key) {
    case 'basics': bus(70, 75, 2, 0, 0); for (let i = 0; i < 4; i++) drawPassenger(c, 160 + i * 30, 95, 28, 0); arrowPath(c, 70, 18, 10); c.fill(); break;
    case 'sizes': [2, 3, 4].forEach((l, i) => { drawBus(c, 60 + i * 90, 75, 30, 30 * l, 0, 2 + i, { seats: true, cap: CAP_BY_LEN[l], fill: 0 }); c.fillStyle = '#fff'; c.fillText(CAP_BY_LEN[l] + ' seats', 60 + i * 90 + 38, 140); }); break;
    case 'barrier': bus(80, 75, 2, Math.PI / 2, 1); drawCone(c, 170, 75, 46); drawCone(c, 230, 75, 46); break;
    case 'mystery': bus(90, 75, 2, 0, 4, { mystery: true }); c.fillText('→', 150, 75); bus(210, 75, 2, 0, 4); break;
    case 'lock': bus(90, 75, 2, 0, 1, { lock: 1 }); bus(210, 75, 2, 0, 3, { key: 1 }); break;
    case 'frozen': bus(150, 75, 2, 0, 5, { frozen: 3 }); break;
    case 'tunnel': { c.fillStyle = '#3f3f46'; rr(c, 30, 52, 46, 46, 8); c.fill(); c.fillStyle = '#0b0b0f'; c.beginPath(); c.arc(53, 75, 16, 0, 7); c.fill(); bus(140, 75, 2, Math.PI / 2, 2); c.fillStyle = '#fff'; c.beginPath(); c.arc(70, 40, 13, 0, 7); c.fill(); drawSym(c, 6, 70, 40, 8, PAL()[6]); break; }
    case 'bays4': for (let i = 0; i < 4; i++) { c.strokeStyle = T.bayLine; c.lineWidth = 3; c.strokeRect(40 + i * 56, 30, 50, 90); } break;
    case 'mysteryPass': for (let i = 0; i < 6; i++) drawPassenger(c, 60 + i * 36, 80, 32, i % 3, i >= 3); break;
    case 'moveLimit': c.font = '900 34px system-ui,sans-serif'; c.fillText('12 / 15', 150, 75); break;
    case 'hard': case 'super': c.fillStyle = key === 'hard' ? '#dc2626' : '#7c1d6f'; rr(c, 60, 50, 180, 50, 25); c.fill(); c.fillStyle = '#fff'; c.font = '900 20px system-ui,sans-serif'; c.fillText(key === 'hard' ? 'HARD' : 'SUPER HARD', 150, 76); break;
  }
}
function runIntros(keys, done) {
  if (!keys.length) return done();
  const k = keys[0], [title, text] = INTROS[k];
  showOv('<div class="card"><canvas class="introart" id="introCv"></canvas><h2>' + title + '</h2><p>' + text + '</p><button class="btn primary" data-act="introNext">Got it</button></div>');
  introArt($('introCv'), k);
  ACT.introNext = () => { SAVE.seen[k] = 1; persist(); runIntros(keys.slice(1), done); };
}
function startLevel(n) {
  G.mode = 'level'; G.num = n; G.active = false;
  showOv('<div class="card"><h2>Level ' + n + '</h2><div class="spinner"></div><p>Building the car park…</p></div>');
  setTimeout(() => {
    let lv; try { lv = getLevel(n); } catch (e) { showOv('<div class="card"><h2>Sorry</h2><p>That level could not be built: ' + e.message + '</p><button class="btn" data-act="home">Home</button></div>'); return; }
    G.lv = lv; runIntros(featuresOf(lv), beginLevel);
  }, 40);
}
function startDaily() {
  const d = todayStr(); G.mode = 'daily'; G.num = 0; G.active = false;
  showOv('<div class="card"><h2>Daily Challenge</h2><div class="spinner"></div><p>Building today\'s car park…</p></div>');
  setTimeout(() => { const key = 'daily:' + d; if (!levelCache.has(key)) levelCache.set(key, dailyLevel(d)); G.lv = levelCache.get(key); runIntros(featuresOf(G.lv), beginLevel); }, 40);
}
function homeScreen() {
  G.active = false;
  const n = SAVE.unlocked, d = todayStr();
  showOv('<div class="screen"><h1>Bus Crowd</h1><canvas class="homeart" id="homeCv"></canvas><p class="sub">Match the colours, clear the car park.</p>' +
    '<button class="btn primary" data-act="play" style="font-size:21px;padding:16px">Play · Level ' + n + '</button>' +
    '<div class="row"><button class="btn" data-act="map">Levels</button><button class="btn" data-act="daily">Daily ' + (SAVE.daily[d] ? '✓' : '') + '</button></div>' +
    '<div class="row"><button class="btn" data-act="shop">Shop</button><button class="btn" data-act="settings">Settings</button></div>' +
    '<div class="reward" style="font-size:18px"><span class="coin"></span>' + SAVE.coins + '</div>' +
    '<p class="small">No adverts, no purchases, no tracking. Works offline. Progress is saved on this device only.</p></div>', true);
  const cvs = $('homeCv'), dd = Math.min(2, window.devicePixelRatio || 1); cvs.width = 360 * dd; cvs.height = 180 * dd;
  const c = cvs.getContext('2d'); c.scale(dd, dd); if (!PATS) makePatterns(c);
  const T = TH(); c.fillStyle = T.park; rr(c, 10, 10, 340, 160, 18); c.fill();
  [[60, 90, 3, 0, 0], [120, 90, 2, Math.PI, 1], [200, 60, 2, Math.PI / 2, 2], [200, 125, 3, -Math.PI / 2, 3], [300, 90, 3, 0, 4]].forEach(([x, y, l, r, col]) => drawBus(c, x, y, 38, 44 * l - 8, r, col));
}
function mapScreen() {
  G.active = false;
  const top = Math.max(SAVE.unlocked + 15, 30);
  let html = '<div class="screen" id="mapScr"><div class="topbar"><button class="iconbtn" data-act="home" aria-label="Back"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" stroke="currentColor" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg></button><h2>Levels</h2><div class="coinpill"><span class="coin"></span>' + SAVE.coins + '</div></div><div class="map">';
  for (let n = 1; n <= top; n++) {
    const tier = n <= HAND_LEVELS.length ? (n === 10 ? 'hard' : 'normal') : (levelCache.get(n) ? levelCache.get(n).tier : tierFor(n));
    const st = SAVE.stars[n] || 0, locked = n > SAVE.unlocked, cur = n === SAVE.unlocked;
    const off = 50 + Math.sin(n * 0.9) * 30;
    const stars = st ? '<div class="stars sm">' + [0, 1, 2].map(i => '<svg viewBox="0 0 24 24"><path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4 6.1 20.5l1.2-6.5L2.5 9.4l6.6-.9z" fill="' + (i < st ? '#fbbf24' : '#cbd5e1') + '"/></svg>').join('') + '</div>' : '';
    html += '<div style="padding-left:calc(' + off + '% - 36px)"><button class="node ' + tier + (locked ? ' locked' : '') + (cur ? ' cur' : '') + '" ' + (locked ? 'disabled aria-label="Level ' + n + ' locked"' : 'data-act="lvl" data-arg="' + n + '"') + ' id="node' + n + '">' + (locked ? '<svg viewBox="0 0 24 24" width="22" height="22"><rect x="5" y="10" width="14" height="10" rx="2" fill="currentColor"/><path d="M8 10V7a4 4 0 018 0v3" stroke="currentColor" stroke-width="2.5" fill="none"/></svg>' : n) + stars + (tier !== 'normal' ? '<span class="tag">' + (tier === 'hard' ? 'HARD' : 'SUPER HARD') + '</span>' : '') + '</button></div>';
  }
  html += '</div><p class="small">More levels unlock as you play. Every level has been checked by the solver.</p></div>';
  showOv(html, true);
  const cur = $('node' + SAVE.unlocked); if (cur) cur.scrollIntoView({ block: 'center' });
}
function shopScreen(tab) {
  G.active = false; tab = tab || 'boosters';
  let html = '<div class="screen"><div class="topbar"><button class="iconbtn" data-act="home" aria-label="Back"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" stroke="currentColor" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg></button><h2>Shop</h2><div class="coinpill"><span class="coin"></span>' + SAVE.coins + '</div></div>' +
    '<div class="tabs"><button class="btn' + (tab === 'boosters' ? ' sel' : '') + '" data-act="shop" data-arg="boosters">Boosters</button><button class="btn' + (tab === 'skins' ? ' sel' : '') + '" data-act="shop" data-arg="skins">Skins</button></div><div class="list">';
  if (tab === 'boosters') {
    for (const k of BOOSTER_KEYS) html += '<div class="item"><div class="ic">' + ICONS[k] + '</div><div class="tx"><b>' + BOOST[k].name + ' · ' + (SAVE.boosters[k] || 0) + ' owned</b><span>' + BOOST[k].desc + '</span></div><button class="btn gold" data-act="buy" data-arg="' + k + '"' + (SAVE.coins < BOOSTER_PRICE ? ' disabled' : '') + '>' + BOOSTER_PRICE + '</button></div>';
  } else {
    for (const [k, s] of Object.entries(BUS_SKINS)) html += skinItem('bus', k, s, '<canvas id="sk_bus_' + k + '"></canvas>');
    for (const [k, s] of Object.entries(STATIONS)) html += skinItem('station', k, s, '<div class="ic" style="background:' + s.bg + ';border:3px solid ' + s.park + '"></div>');
  }
  html += '</div><p class="small">Coins are earned by playing. There is nothing to buy with real money.</p></div>';
  showOv(html, true);
  if (tab === 'skins') for (const k of Object.keys(BUS_SKINS)) {
    const cvs = $('sk_bus_' + k), d = 2; cvs.width = 64 * d; cvs.height = 46 * d; const c = cvs.getContext('2d'); c.scale(d, d);
    const keep = SAVE.skin.bus; SAVE.skin.bus = k; drawBus(c, 32, 23, 24, 54, Math.PI / 2, 1); SAVE.skin.bus = keep;
  }
}
function skinItem(kind, k, s, preview) {
  const owned = SAVE.owned[kind].includes(k), on = SAVE.skin[kind] === k;
  const btn = on ? '<button class="btn" disabled>In use</button>' : owned ? '<button class="btn primary" data-act="equip" data-arg="' + kind + ':' + k + '">Use</button>' :
    '<button class="btn gold" data-act="buySkin" data-arg="' + kind + ':' + k + '"' + (SAVE.coins < s.price ? ' disabled' : '') + '>' + s.price + '</button>';
  return '<div class="item">' + preview + '<div class="tx"><b>' + s.name + '</b><span>' + (kind === 'bus' ? 'Bus style' : 'Station theme') + '</span></div>' + btn + '</div>';
}
function settingsScreen(from) {
  const s = SAVE.settings;
  const tg = (k, label) => '<button class="toggle" data-act="toggle" data-arg="' + k + '" role="switch" aria-checked="' + !!s[k] + '"><span>' + label + '</span><span class="sw' + (s[k] ? ' on' : '') + '"></span></button>';
  showOv('<div class="screen"><div class="topbar"><button class="iconbtn" data-act="' + (from === 'pause' ? 'pause' : 'home') + '" aria-label="Back"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" stroke="currentColor" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg></button><h2>Settings</h2><div style="width:42px"></div></div>' +
    '<div class="list">' + tg('sfx', 'Sound effects') + tg('music', 'Music') + tg('vibe', 'Vibration') + tg('cb', 'Colour-blind mode') + '</div>' +
    '<p class="small">Colour-blind mode switches to a safer palette and adds a pattern to every bus. Each colour always has its own symbol: ' +
    COLOUR_NAMES.map((n, i) => n + ' ' + SYMBOL_NAMES[i]).join(', ') + '.</p>' +
    '<button class="btn danger" data-act="reset" style="margin-top:18px">Reset progress</button>' +
    '<p class="small">Bus Crowd makes no network connections, shows no adverts and collects no data. Your progress lives only in this browser\'s storage.</p></div>', true);
  ACT._settingsFrom = from;
}
function pauseScreen() {
  showOv('<div class="card"><h2>Paused</h2>' +
    '<button class="btn primary" data-act="resume">Resume</button><button class="btn" data-act="retry">Restart level</button>' +
    '<button class="btn" data-act="settingsP">Settings</button><div class="row"><button class="btn" data-act="map">Levels</button><button class="btn" data-act="home">Home</button></div></div>');
}

const ACT = {
  play: () => startLevel(SAVE.unlocked),
  lvl: a => startLevel(+a),
  next: () => startLevel(G.num + 1),
  retry: () => { if (G.lv) { G.active = false; beginLevel(); } },
  map: () => mapScreen(),
  home: () => homeScreen(),
  daily: () => startDaily(),
  shop: a => shopScreen(a),
  settings: () => settingsScreen('home'),
  settingsP: () => settingsScreen('pause'),
  pause: () => { if (G.active) pauseScreen(); else homeScreen(); },
  resume: () => hideScreen(),
  closeOv: () => hideScreen(),
  showEndAgain: () => { G.endShown = false; hideScreen(); },
  endBoost: a => useBooster(a, true),
  buyUse: a => {
    const [k, end] = a.split(':');
    if (SAVE.coins < BOOSTER_PRICE) return;
    SAVE.coins -= BOOSTER_PRICE; SAVE.boosters[k]++; persist(); AU.play('coin');
    if (end) { G.endShown = true; } else hideScreen();
    useBooster(k, !!end); hud();
  },
  buy: k => { if (SAVE.coins < BOOSTER_PRICE) return; SAVE.coins -= BOOSTER_PRICE; SAVE.boosters[k]++; persist(); AU.play('coin'); shopScreen('boosters'); },
  buySkin: a => { const [kind, k] = a.split(':'), s = kind === 'bus' ? BUS_SKINS[k] : STATIONS[k]; if (SAVE.coins < s.price) return; SAVE.coins -= s.price; SAVE.owned[kind].push(k); SAVE.skin[kind] = k; persist(); AU.play('coin'); shopScreen('skins'); },
  equip: a => { const [kind, k] = a.split(':'); SAVE.skin[kind] = k; persist(); shopScreen('skins'); },
  toggle: k => { SAVE.settings[k] = !SAVE.settings[k]; persist(); AU.init(); AU.apply(); settingsScreen(ACT._settingsFrom); },
  reset: () => showOv('<div class="card"><h2>Reset progress?</h2><p>This deletes your stars, coins, boosters and skins on this device. It can\'t be undone.</p><button class="btn danger" data-act="resetYes">Yes, reset everything</button><button class="btn" data-act="settings">Cancel</button></div>'),
  resetYes: () => { SAVE = defaultSave(); persist(); AU.apply(); toast('Progress reset'); homeScreen(); },
};
OV.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
  AU.init(); AU.play('click');
  const f = ACT[b.dataset.act]; if (f) f(b.dataset.arg, b);
});
$('btnPause').addEventListener('click', () => { AU.init(); AU.play('click'); ACT.pause(); });

// ---------- Boot ----------
layout();
requestAnimationFrame(frame);
homeScreen();
