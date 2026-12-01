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
  day: { name: 'Sunny Day', price: 0, bg: '#9bd774', grass2: '#88c862', road: '#4b5563', roadLine: '#f8fafc', kerb: '#e7e5e4', park: '#6f7683', park2: '#666d7a', parkLine: 'rgba(255,255,255,.3)', bay: '#5a626f', bayLine: '#facc15', plat: '#efe3cc', tile: 'rgba(120,90,50,.13)', rope: '#c0262d', walk: '#f8f1e3', post: '#475569', text: '#14212e', tree: '#3f9b4a', tree2: '#5cbf63', trunk: '#7c5a3a' },
  night: { name: 'Night Lights', price: 150, bg: '#1d3a2b', grass2: '#183224', road: '#1c2230', roadLine: '#cbd5e1', kerb: '#64748b', park: '#323a4a', park2: '#2c3443', parkLine: 'rgba(170,200,255,.22)', bay: '#262d3b', bayLine: '#fde047', plat: '#3b4660', tile: 'rgba(255,255,255,.07)', rope: '#a78bfa', walk: '#4a5674', post: '#cbd5e1', text: '#e8eef6', tree: '#2b5d3e', tree2: '#367a50', trunk: '#4b3a2a' },
  seaside: { name: 'Seaside', price: 250, bg: '#f1dca2', grass2: '#e6cd88', road: '#5b6470', roadLine: '#ffffff', kerb: '#ffffff', park: '#7d8a97', park2: '#75828f', parkLine: 'rgba(255,255,255,.32)', bay: '#5f6b78', bayLine: '#ffffff', plat: '#cdeffc', tile: 'rgba(14,116,144,.12)', rope: '#0284c7', walk: '#e8f7fd', post: '#f8fafc', text: '#14212e', tree: '#16a34a', tree2: '#4ade80', trunk: '#a16207' },
};
const BUS_SKINS = { classic: { name: 'Classic', price: 0 }, retro: { name: 'Retro Stripe', price: 150 }, coach: { name: 'Luxury Coach', price: 250 } };
const PAL = () => SAVE.settings.cb ? PALETTES.cb : PALETTES.std;
const TH = () => STATIONS[SAVE.skin.station] || STATIONS.day;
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
  } else if (o.seats && o.cap > 10) {
    const top = T + bw * 0.42, avail = bl - bw * 0.42 - bw * 0.1, f = clamp(o.fill / o.cap, 0, 1);
    rr(c, L + bw * 0.16, top, bw * 0.68, avail, bw * 0.12); c.fillStyle = 'rgba(0,0,0,.25)'; c.fill();
    if (f > 0) { rr(c, L + bw * 0.16, top + avail * (1 - f), bw * 0.68, avail * f, bw * 0.12); c.fillStyle = 'rgba(255,255,255,.85)'; c.fill(); }
    c.save(); c.rotate(-rot); c.font = '900 ' + Math.round(clamp(bw * 0.34, 8, 15)) + 'px system-ui,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineWidth = 3; c.strokeStyle = shade(base, -0.5); c.strokeText(o.fill + '/' + o.cap, 0, bw * 0.15); c.fillStyle = '#fff'; c.fillText(o.fill + '/' + o.cap, 0, bw * 0.15);
    c.restore();
    drawSym(c, col, 0, T + bw * 0.21, bw * 0.1, '#fff', inkDark);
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
// A little person seen from the side. `phase` drives the walk cycle; `facing` is 1 (right) or -1 (left).
function drawPassenger(c, x, y, s, col, hidden, alpha, phase, moving, facing) {
  const a = alpha == null ? 1 : alpha;
  if (a <= 0.01) return;
  phase = phase || 0; facing = facing || 1;
  if (a < 1) { c.save(); c.globalAlpha *= a; }
  const base = hidden ? '#475569' : PAL()[col], dark = hidden ? '#1e293b' : shade(base, -0.45);
  const sw = moving ? Math.sin(phase) : 0, yy = y - (moving ? Math.abs(Math.cos(phase)) * s * 0.07 : 0);
  c.fillStyle = 'rgba(0,0,0,.2)'; c.beginPath(); c.ellipse(x, y + s * 0.5, s * 0.28, s * 0.08, 0, 0, 7); c.fill();
  c.lineCap = 'round'; c.strokeStyle = dark; c.lineWidth = s * 0.13;
  const hip = yy + s * 0.2, leg = s * 0.3;
  c.beginPath();
  c.moveTo(x - s * 0.06, hip); c.lineTo(x - s * 0.06 + sw * leg * 0.55 * facing, hip + leg);
  c.moveTo(x + s * 0.06, hip); c.lineTo(x + s * 0.06 - sw * leg * 0.55 * facing, hip + leg);
  c.stroke();
  c.lineWidth = s * 0.1; c.strokeStyle = shade(base, -0.25);
  c.beginPath(); c.moveTo(x, yy - s * 0.04); c.lineTo(x - sw * s * 0.2 * facing, yy + s * 0.2); c.stroke();
  rr(c, x - s * 0.23, yy - s * 0.15, s * 0.46, s * 0.42, s * 0.17); c.fillStyle = base; c.fill();
  c.lineWidth = Math.max(1, s * 0.06); c.strokeStyle = dark; c.stroke();
  c.lineWidth = s * 0.1; c.strokeStyle = shade(base, -0.1);
  c.beginPath(); c.moveTo(x, yy - s * 0.04); c.lineTo(x + sw * s * 0.2 * facing, yy + s * 0.2); c.stroke();
  c.lineCap = 'butt';
  c.beginPath(); c.arc(x + facing * s * 0.03, yy - s * 0.33, s * 0.19, 0, 7); c.fillStyle = hidden ? '#64748b' : shade(base, 0.5); c.fill();
  c.lineWidth = Math.max(1, s * 0.06); c.strokeStyle = dark; c.stroke();
  c.fillStyle = dark; c.beginPath(); c.arc(x + facing * s * 0.12, yy - s * 0.35, Math.max(0.8, s * 0.03), 0, 7); c.fill();
  if (hidden) { c.fillStyle = '#fff'; c.font = '900 ' + Math.round(s * 0.36) + 'px system-ui,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('?', x, yy + s * 0.07); }
  else drawSym(c, col, x, yy + s * 0.06, s * 0.11, '#fff', 'rgba(0,0,0,.45)');
  if (a < 1) c.restore();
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
  liftMode: false, rot: 0, loopIdx: [], rk: new Map(), enterAt: new Map(), cev: [], visTail: 0, waitF: 0, hintId: -1, hintKey: '', active: false, lastFrame: 0, boostersUsed: 0, walkPhase: 0, qMoving: false };
const levelCache = new Map();
function getLevel(n) {
  if (!levelCache.has(n)) levelCache.set(n, n <= HAND_LEVELS.length ? handLevel(n) : generateLevel(n));
  return levelCache.get(n);
}
// Big levels take a moment to build, so they are built on a background thread (made from this page's own
// code, no network) and the next level is prepared while you play the current one.
const LV_WAIT = new Map();
let LV_WORKER = null;
try {
  const src = $('core').textContent + '\nonmessage = e => { const n = e.data.n; try { postMessage({ n, lv: generateLevel(n) }); } catch (err) { postMessage({ n, err: String(err) }); } };';
  LV_WORKER = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
  LV_WORKER.onmessage = e => {
    const { n, lv } = e.data;
    if (lv) levelCache.set(n, lv);
    const cb = LV_WAIT.get(n); LV_WAIT.delete(n);
    if (typeof cb === 'function') cb(lv || null);
  };
  LV_WORKER.onerror = () => { LV_WORKER = null; for (const [n, cb] of LV_WAIT) if (typeof cb === 'function') { LV_WAIT.delete(n); try { cb(getLevel(n)); } catch (err) { cb(null); } } };
} catch (e) { LV_WORKER = null; }
function prefetchLevel(n) {
  if (!LV_WORKER || n <= HAND_LEVELS.length || levelCache.has(n) || LV_WAIT.has(n)) return;
  LV_WAIT.set(n, true); LV_WORKER.postMessage({ n });
}
function getLevelAsync(n, cb) {
  if (levelCache.has(n) || n <= HAND_LEVELS.length || !LV_WORKER) { let lv = null; try { lv = getLevel(n); } catch (e) { /* reported below */ } cb(lv); return; }
  const had = LV_WAIT.has(n);
  LV_WAIT.set(n, lv => cb(lv || (() => { try { return getLevel(n); } catch (e) { return null; } })()));
  if (!had) LV_WORKER.postMessage({ n });
}
function todayStr() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
const busy = t => { if (t > G.busyUntil) G.busyUntil = t; };

function beginLevel() {
  const lv = G.lv;
  G.S = compile(lv); G.st = initState(G.S);
  G.moves = 0; G.history = []; G.revealed = new Set(); G.extraUsed = 0; G.liftMode = false; G.boostersUsed = 0;
  G.walkers = []; G.parts = []; G.fx = []; G.tBoard = 0; G.busyUntil = 0; G.pendingEnd = null; G.endShown = false;
  G.hintKey = ''; G.hintId = -1; G.active = true;
  G.slotFree = new Array(G.st.bays.length).fill(0);
  rebuildVisuals(true);
  hideScreen(); layout(); hud();
  setTip(lv.tip || '');
}
// Snap all visuals to the logical state (used at start, after Undo).
function rebuildVisuals(fresh) {
  const S = G.S, st = G.st, now = nowS();
  G.V = S.buses.map(() => ({ phase: 'park' }));
  for (const b of S.buses) {
    const v = G.V[b.id];
    if (!st.rem[b.id]) { v.phase = isPresent(S, st, b.id) ? 'park' : 'hidden'; continue; }
    const slot = st.bays.findIndex(x => x && x.id === b.id);
    if (slot < 0) { v.phase = 'gone'; continue; }
    Object.assign(v, { phase: 'out', slot, t0: now - 2, tArr: now - 2, tDep: Infinity, fills: new Array(st.bays[slot].fill).fill(-1), route: null, lift: false });
  }
  G.walkers = []; G.tBoard = now; G.busyUntil = now;
  G.slotFree = st.bays.map(b => b ? Infinity : 0);
  if (fresh) G.rot = 0;
  crowdReset();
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
function setTip(t) { const el = $('tip'); el.textContent = t; el.classList.toggle('show', !!t); }

// ---------- Paths (polylines walked or driven at constant speed) ----------
function mkPath(pts) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, cum, L: cum[cum.length - 1] };
}
function pathAt(p, s) {
  const { pts, cum } = p;
  if (s <= 0) return pts[0].slice();
  if (s >= p.L) return pts[pts.length - 1].slice();
  let i = 1; while (cum[i] < s) i++;
  const k = (s - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1);
  return [lerp(pts[i - 1][0], pts[i][0], k), lerp(pts[i - 1][1], pts[i][1], k)];
}
// Heading (canvas rotation, 0 = nose up) found by looking a little behind and ahead, so turns are smooth.
function pathRot(p, s, d) {
  const a = pathAt(p, Math.max(0, s - d)), b = pathAt(p, Math.min(p.L, s + d));
  return Math.atan2(b[0] - a[0], -(b[1] - a[1]));
}
function arcPts(out, cx, cy, r, a0, a1, n) { for (let i = 1; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); } }

// ---------- Layout ----------
let BG = null;
function layout() {
  const r = cv.getBoundingClientRect();
  VW = r.width; VH = r.height; DPR = Math.min(2.5, window.devicePixelRatio || 1);
  cv.width = Math.max(1, Math.round(VW * DPR)); cv.height = Math.max(1, Math.round(VH * DPR));
  if (!PATS) makePatterns(ctx);
  if (!G.S || VW < 10 || VH < 10) return;
  const S = G.S, pad = 8, bayN = G.st.bays.length;
  // Top to bottom: passenger queue, boarding bays, then the road-ringed car park gets everything else.
  const qH = clamp(VH * 0.24, 120, 220);
  const baysH = clamp(VH * 0.13, 62, 100);
  const parkTop = qH + baysH + 2;
  const availH = VH - parkTop - 4, availW = VW - pad * 2;
  const cell = Math.floor(Math.min(availW / (S.w + 1.8), availH / (S.h + 1.8), 64));
  const rw = cell * 0.85;
  const gridW = cell * S.w, gridH = cell * S.h;
  const gx = Math.round((VW - gridW) / 2), gy = Math.round(parkTop + rw + 5);
  const roadY = gy - 5 - rw / 2;
  const loop = { x0: gx - 5 - rw / 2, y0: roadY, x1: gx + gridW + 5 + rw / 2, y1: gy + gridH + 5 + rw / 2, r: rw * 0.9 };
  const slotW = Math.min((VW - pad * 2) / bayN, 92), bx0 = (VW - slotW * bayN) / 2;
  const sp = clamp(VW / 30, 11, 17), lh = sp * 1.5;
  const qx0 = pad + 2, qx1 = VW - pad - 2, qy0 = 4, qy1 = qH - 8;
  const nL = Math.max(2, Math.floor((qy1 - qy0) / lh));
  LAY = { pad, cell, rw, gridW, gridH, gx, gy, roadY, loop, baysY: qH, baysH, slotW, bx0, bayN, qx0, qx1, qy0, qy1, sp, lh, nL };
  LAY.qPath = buildQueuePath(); LAY.loopPath = buildLoopPath();
  renderBG();
}
window.addEventListener('resize', () => requestAnimationFrame(layout));
if (window.ResizeObserver) new ResizeObserver(() => layout()).observe(cv);
function busGeo(b) {
  return { x: LAY.gx + b.x * LAY.cell, y: LAY.gy + b.y * LAY.cell, w: LAY.cell * BUS_W, l: LAY.cell * (b.len - BUS_GAP), rot: b.d * Math.PI / 4 };
}
const slotPos = s => [LAY.bx0 + (s + 0.5) * LAY.slotW, LAY.baysY + LAY.baysH * 0.5];
const bayBusW = () => Math.min(LAY.slotW * 0.6, LAY.baysH * 0.46);
const bayBusL = len => LAY.baysH * [0, 0, 0.66, 0.78, 0.9][len];
// The queue snakes back and forth between ropes. s = 0 is the front, where people leave to board.
function buildQueuePath() {
  const { qx0, qx1, qy0, qy1, sp } = LAY, m = sp * 0.95;
  const x0 = qx0 + m, x1 = qx1 - m, y0 = qy0 + m * 0.85, y1 = qy1 - m * 0.6, R = (y1 - y0) / 2, cx = (x0 + x1) / 2;
  const pts = [[cx, y1], [x0 + R, y1]];
  arcPts(pts, x0 + R, y0 + R, R, Math.PI / 2, Math.PI * 1.5, 14);
  pts.push([x1 - R, y0]);
  arcPts(pts, x1 - R, y0 + R, R, -Math.PI / 2, Math.PI / 2, 14);
  pts.push([cx, y1]);
  const p = mkPath(pts);
  Object.assign(p, { x0, x1, y0, y1, R, cx });
  const inf = { x0: x0 + sp * 1.2, x1: x1 - sp * 1.2, y0: y0 + sp * 1.25, y1: y1 - sp * 0.85, gx: sp * 0.82, gy: sp * 0.95 };
  inf.cols = Math.max(4, Math.floor((inf.x1 - inf.x0) / inf.gx)); inf.rows = Math.max(1, Math.floor((inf.y1 - inf.y0) / inf.gy));
  inf.x0 += ((inf.x1 - inf.x0) - inf.cols * inf.gx) / 2;
  p.inf = inf;
  return p;
}
// Centre line of the road round the car park, clockwise from the top-left.
function buildLoopPath() {
  const { x0, y0, x1, y1, r } = LAY.loop, pts = [[x0 + r, y0]];
  pts.push([x1 - r, y0]); arcPts(pts, x1 - r, y0 + r, r, -Math.PI / 2, 0, 6);
  pts.push([x1, y1 - r]); arcPts(pts, x1 - r, y1 - r, r, 0, Math.PI / 2, 6);
  pts.push([x0 + r, y1]); arcPts(pts, x0 + r, y1 - r, r, Math.PI / 2, Math.PI, 6);
  pts.push([x0, y0 + r]); arcPts(pts, x0 + r, y0 + r, r, Math.PI, Math.PI * 1.5, 6);
  return mkPath(pts);
}
function loopParam(x, y) {
  const p = LAY.loopPath; let best = 0, bd = 1e9;
  for (let i = 1; i < p.pts.length; i++) {
    const [ax, ay] = p.pts[i - 1], [bx, by] = p.pts[i], dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
    const k = clamp(((x - ax) * dx + (y - ay) * dy) / l2, 0, 1), d = Math.hypot(ax + dx * k - x, ay + dy * k - y);
    if (d < bd) { bd = d; best = p.cum[i - 1] + k * (p.cum[i] - p.cum[i - 1]); }
  }
  return best;
}
// Route for a bus leaving the car park: straight out onto the ring road, round the shorter way, then up into its bay.
function exitRoute(b, slot) {
  const g = busGeo(b), [ux, uy] = DV[b.d], { x0, y0, x1, y1, r } = LAY.loop, lp = LAY.loopPath;
  let t = 1e9;
  if (ux > 1e-6) t = Math.min(t, (x1 - g.x) / ux); if (ux < -1e-6) t = Math.min(t, (x0 - g.x) / ux);
  if (uy > 1e-6) t = Math.min(t, (y1 - g.y) / uy); if (uy < -1e-6) t = Math.min(t, (y0 - g.y) / uy);
  const P = [g.x + ux * t, g.y + uy * t];
  const [bx, by] = slotPos(slot), qx = clamp(bx, x0 + r, x1 - r);
  const sP = loopParam(P[0], P[1]), sQ = qx - (x0 + r), L = lp.L;
  const fwd = (sQ - sP + L) % L, back = L - fwd, pts = [[g.x, g.y], P];
  const dir = fwd <= back ? 1 : -1, dist = Math.min(fwd, back);
  for (let s = 0; s < dist; s += LAY.rw * 0.4) pts.push(pathAt(lp, ((sP + dir * s) % L + L) % L));
  pts.push([qx, y0], [bx, y0], [bx, by]);
  return mkPath(pts);
}
const QF = () => [LAY.qPath.cx, LAY.qPath.y1];
const walkDur = slot => { const [bx, by] = slotPos(slot), f = QF(); return clamp(0.35 + Math.hypot(bx - f[0], by - f[1]) / (LAY.sp * 30), 0.4, 0.75); };

// Everything that never moves is painted once into an offscreen canvas.
function renderBG() {
  BG = BG || document.createElement('canvas');
  BG.width = cv.width; BG.height = cv.height;
  const c = BG.getContext('2d'); c.setTransform(DPR, 0, 0, DPR, 0, 0);
  const T = TH(), L = LAY, rnd = mulberry32(12345);
  c.fillStyle = T.bg; c.fillRect(0, 0, VW, VH);
  for (let i = 0; i < 260; i++) { c.fillStyle = T.grass2; c.beginPath(); c.ellipse(rnd() * VW, rnd() * VH, 2 + rnd() * 5, 1 + rnd() * 2, 0, 0, 7); c.fill(); }
  // passenger plaza
  c.fillStyle = 'rgba(0,0,0,.12)'; rr(c, 4, 2, VW - 8, L.baysY + 2, 14); c.fill();
  c.fillStyle = T.plat; rr(c, 4, 0, VW - 8, L.baysY, 14); c.fill();
  c.strokeStyle = T.tile; c.lineWidth = 1; c.beginPath();
  for (let x = 4 + L.sp * 0.75; x < VW - 4; x += L.sp * 0.75) { c.moveTo(x, 2); c.lineTo(x, L.baysY - 2); }
  for (let y = L.sp * 0.75; y < L.baysY; y += L.sp * 0.75) { c.moveTo(6, y); c.lineTo(VW - 6, y); }
  c.stroke();
  drawRopes(c, T);
  // bus station bays
  const n = L.bayN, bw = L.slotW * n + 12, bxl = L.bx0 - 6;
  c.fillStyle = T.bay; c.fillRect(bxl, L.baysY - 2, bw, L.roadY - L.baysY + 2);
  c.fillStyle = T.edge || T.bayLine; c.fillRect(bxl, L.baysY - 3, bw, 4);
  for (let s = 0; s <= n; s++) {
    const x = L.bx0 + s * L.slotW;
    c.strokeStyle = s > G.lv.bays ? '#22c55e' : T.bayLine; c.lineWidth = 3;
    c.beginPath(); c.moveTo(x, L.baysY + 4); c.lineTo(x, L.baysY + L.baysH - 6); c.stroke();
  }
  c.fillStyle = 'rgba(255,255,255,.55)'; c.font = '800 11px system-ui,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'bottom';
  for (let s = 0; s < n; s++) c.fillText(s >= G.lv.bays ? '+' : String(s + 1), L.bx0 + (s + 0.5) * L.slotW, L.baysY + L.baysH - 2);
  // roads: a full-width road past the bays and a ring round the car park
  const lp = L.loopPath;
  const strokeRoads = (w, col, dash) => {
    c.strokeStyle = col; c.lineWidth = w; c.lineJoin = 'round'; c.setLineDash(dash || []);
    c.beginPath(); lp.pts.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.closePath(); c.stroke();
    c.beginPath(); c.moveTo(-10, L.roadY); c.lineTo(VW + 10, L.roadY); c.stroke();
    c.setLineDash([]);
  };
  strokeRoads(L.rw + 8, T.kerb); strokeRoads(L.rw, T.road); strokeRoads(2, T.roadLine, [L.rw * 0.35, L.rw * 0.35]);
  // trees on the verges
  const tree = (x, y, s) => {
    c.fillStyle = 'rgba(0,0,0,.18)'; c.beginPath(); c.ellipse(x + s * 0.15, y + s * 0.5, s * 0.6, s * 0.22, 0, 0, 7); c.fill();
    c.fillStyle = T.trunk; c.fillRect(x - s * 0.08, y, s * 0.16, s * 0.45);
    for (const [ox, oy, rr2, col] of [[0, -0.1, 0.5, T.tree], [-0.25, 0.05, 0.36, T.tree], [0.25, 0.05, 0.36, T.tree], [-0.1, -0.25, 0.26, T.tree2]]) {
      c.fillStyle = col; c.beginPath(); c.arc(x + ox * s, y + oy * s, rr2 * s, 0, 7); c.fill();
    }
  };
  const edgeL = L.loop.x0 - L.rw / 2 - 6, edgeR = L.loop.x1 + L.rw / 2 + 6, bottom = L.loop.y1 + L.rw / 2 + 6;
  for (let y = L.roadY + L.rw * 1.2; y < bottom; y += L.cell * 1.3) {
    if (edgeL > 4) tree(edgeL - Math.min(edgeL, L.cell) * 0.45, y + rnd() * 8, L.cell * 0.7);
    if (VW - edgeR > 4) tree(edgeR + Math.min(VW - edgeR, L.cell) * 0.45, y + rnd() * 8, L.cell * 0.7);
  }
  for (let x = L.cell * 0.4; bottom + L.cell * 0.5 < VH && x < VW; x += L.cell * 1.2) tree(x + rnd() * 10, bottom + L.cell * 0.4 + rnd() * 6, L.cell * 0.7);
  // the car park itself
  c.fillStyle = T.kerb; rr(c, L.gx - 5, L.gy - 5, L.gridW + 10, L.gridH + 10, 10); c.fill();
  c.fillStyle = T.park; rr(c, L.gx - 1, L.gy - 1, L.gridW + 2, L.gridH + 2, 7); c.fill();
  for (let i = 0; i < L.gridW * L.gridH / 60; i++) { c.fillStyle = rnd() < 0.5 ? T.park2 : 'rgba(255,255,255,.04)'; c.fillRect(L.gx + rnd() * L.gridW, L.gy + rnd() * L.gridH, 2, 2); }
  c.strokeStyle = T.parkLine; c.lineWidth = 1.2; c.setLineDash([3, 6]); c.beginPath();
  for (let x = 1; x < G.S.w; x++) { c.moveTo(L.gx + x * L.cell, L.gy + 3); c.lineTo(L.gx + x * L.cell, L.gy + L.gridH - 3); }
  for (let y = 1; y < G.S.h; y++) { c.moveTo(L.gx + 3, L.gy + y * L.cell); c.lineTo(L.gx + L.gridW - 3, L.gy + y * L.cell); }
  c.stroke(); c.setLineDash([]);
  c.strokeStyle = T.parkLine; c.lineWidth = 2; c.beginPath();
  for (let x = 0; x <= G.S.w; x++) { const px = L.gx + x * L.cell; c.moveTo(px, L.gy); c.lineTo(px, L.gy + L.cell * 0.25); c.moveTo(px, L.gy + L.gridH); c.lineTo(px, L.gy + L.gridH - L.cell * 0.25); }
  for (let y = 0; y <= G.S.h; y++) { const py = L.gy + y * L.cell; c.moveTo(L.gx, py); c.lineTo(L.gx + L.cell * 0.25, py); c.moveTo(L.gx + L.gridW, py); c.lineTo(L.gx + L.gridW - L.cell * 0.25, py); }
  c.stroke();
  for (const [x, y] of G.lv.barriers) drawCone(c, L.gx + x * L.cell, L.gy + y * L.cell, L.cell * 0.8);
}
function drawRopes(c, T) {
  const qp = LAY.qPath, w = LAY.sp * 1.5, walk = T.walk || '#f8f1e3';
  const strokeLoop = (lw, col) => { c.strokeStyle = col; c.lineWidth = lw; c.lineJoin = 'round'; c.beginPath(); qp.pts.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.closePath(); c.stroke(); };
  c.fillStyle = 'rgba(0,0,0,.05)'; rr(c, qp.x0, qp.y0, qp.x1 - qp.x0, qp.y1 - qp.y0, qp.R); c.fill();
  strokeLoop(w + 8, 'rgba(0,0,0,.12)'); strokeLoop(w + 5, T.rope); strokeLoop(w, walk);
  // little arrows painted on the walkway show the direction people walk
  c.fillStyle = 'rgba(0,0,0,.09)';
  for (let s = LAY.sp * 3; s < qp.L - LAY.sp * 2; s += LAY.sp * 6) {
    const [x, y] = pathAt(qp, s), r = pathRot(qp, s, 2);
    c.save(); c.translate(x, y); c.rotate(r); c.beginPath(); c.moveTo(0, -4); c.lineTo(4, 3); c.lineTo(-4, 3); c.closePath(); c.fill(); c.restore();
  }
  // the gate: a gap in the rope at the bottom, with an arrow down to the bays
  c.fillStyle = walk; c.fillRect(qp.cx - LAY.sp * 1.3, qp.y1 + w / 2 - 1, LAY.sp * 2.6, 6);
  c.fillStyle = T.bayLine; c.beginPath(); c.moveTo(qp.cx - 7, qp.y1 + w / 2 + 6); c.lineTo(qp.cx + 7, qp.y1 + w / 2 + 6); c.lineTo(qp.cx, qp.y1 + w / 2 + 13); c.closePath(); c.fill();
}
function crowdReset() {
  const S = G.S, st = G.st, k = new Array(8).fill(0);
  G.loopIdx = []; G.rk = new Map(); G.enterAt = new Map(); G.cev = [];
  for (let i = 0; i < st.tail; i++) { const c = S.queue[i]; if (k[c]++ >= st.m[c]) G.loopIdx.push(i); }
  G.loopIdx.forEach((i, r) => G.rk.set(i, r));
  G.visTail = st.tail; G.waitF = st.tail;
}
function loopPos(dr) {
  const qp = LAY.qPath, spc = Math.min(qp.L / Math.max(G.S.K, 1), LAY.sp * 1.05);
  const m = v => ((v % qp.L) + qp.L) % qp.L, p = m(G.rot - dr * spc);
  const a = pathAt(qp, p), b = pathAt(qp, m(p + 3));
  return [a[0], a[1], b[0] > a[0] + 0.05 ? 1 : b[0] < a[0] - 0.05 ? -1 : 1];
}
function infieldPos(w) {
  const f = LAY.qPath.inf, at = i => [f.x0 + ((i % f.cols) + 0.5) * f.gx, f.y0 + (Math.floor(i / f.cols) + 0.5) * f.gy];
  if (w <= 0) return at(0);
  const i = Math.floor(w), k = w - i, a = at(i), b = at(i + 1);
  return [lerp(a[0], b[0], k), lerp(a[1], b[1], k)];
}
function crowdTick(now, dt) {
  while (G.cev.length && G.cev[0].t <= now) {
    const e = G.cev.shift();
    if (e.type === 'leave') {
      const idx = G.loopIdx.indexOf(e.i);
      if (idx >= 0) { const p = loopPos(G.rk.get(e.i)); e.w.from = [p[0], p[1]]; G.loopIdx.splice(idx, 1); G.rk.delete(e.i); }
    } else {
      G.enterAt.set(e.i, { t: now, from: infieldPos(e.i - G.waitF) });
      G.loopIdx.push(e.i); G.rk.set(e.i, G.loopIdx.length - 1); G.visTail++;
    }
  }
  G.loopIdx.forEach((i, r) => { const d = G.rk.get(i); G.rk.set(i, d + clamp(r - d, -dt * 9, dt * 9)); });
  G.rot += dt * LAY.sp * 1.8;
  const gap = G.visTail - G.waitF; G.waitF += Math.min(gap, dt * (gap > 10 ? 30 : 10)); G.qMoving = gap > 0.02;
}

// ---------- Moves ----------
function snapshot() {
  return { st: cloneState(G.st), colours: G.S.buses.map(b => b.c), queue: G.S.queue.slice(), hid: G.S.hid.slice(), moves: G.moves, revealed: [...G.revealed] };
}
function puff(x, y, n) { for (let i = 0; i < n; i++) G.parts.push({ x: x + (Math.random() - 0.5) * 6, y: y + (Math.random() - 0.5) * 6, vx: (Math.random() - 0.5) * 30, vy: -20 - Math.random() * 25, life: 0.35 + Math.random() * 0.3, t: 0, c: -1, r: 3 + Math.random() * 3 }); }
function tapBus(id) {
  const S = G.S, st = G.st, b = S.buses[id], v = G.V[id], now = nowS();
  if (G.liftMode) {
    if (freeBay(st) < 0) { toast('No free bay to lift into'); return; }
    G.liftMode = false; SAVE.boosters.lift--; G.boostersUsed++; persist(); AU.play('booster');
    setTip(G.lv.tip || ''); doMove(id, true); return;
  }
  const why = blockReason(S, st, id);
  if (why === 'locked') { v.shake = now; AU.play('deny'); vibe(20); toast('Locked! The bus with key ' + b.lock + ' must leave first'); return; }
  if (why === 'frozen') { const n = b.frozen - st.exits; v.shake = now; AU.play('deny'); vibe(20); toast('Frozen! ' + n + ' more bus' + (n === 1 ? '' : 'es') + ' must leave first'); return; }
  if (freeBay(st) < 0) { v.shake = now; AU.play('deny'); toast('All bays are full'); return; }
  if (why === 'blocked') {
    let dmin = Infinity, hit = -1;
    for (const j of b.blockers) if (isPresent(S, st, j)) { const d = contactDist(b.box, S.buses[j].box, S.far); if (d < dmin) { dmin = d; hit = j; } }
    if (!isFinite(dmin)) dmin = 0;
    v.bump = { t0: now, dist: (dmin + 0.06) * LAY.cell, k: dmin };
    const hitT = now + 0.1 + dmin * 0.035;
    if (hit >= 0) G.V[hit].jiggle = hitT;
    AU.play('bump', hitT - now); setTimeout(() => vibe(30), (hitT - now) * 1000);
    G.moves++; busy(now + 0.6); hud(); checkEnd(); return;
  }
  doMove(id, false);
}
function doMove(id, lift) {
  const S = G.S, st = G.st, b = S.buses[id], v = G.V[id], now = nowS();
  G.history.push(snapshot()); if (G.history.length > 30) G.history.shift();
  const presentBefore = S.buses.map(o => isPresent(S, st, o.id));
  const ev = [];
  const slot = applyMove(S, st, id, ev);
  if (!lift) G.moves++;
  const g = busGeo(b);
  G.revealed.add(id);
  Object.assign(v, { phase: 'out', lift, t0: now, geo: g, slot, fills: [], tDep: Infinity, bump: null, route: null });
  if (lift) {
    v.t1 = now + 0.28; v.exit = [g.x, g.y - LAY.cell * 0.7];
    v.tArr = Math.max(v.t1 + 0.45, G.slotFree[slot] + 0.05);
  } else {
    v.route = exitRoute(b, slot);
    const dur = clamp(v.route.L / (LAY.cell * 12), 0.7, 1.7);
    v.tArr = Math.max(now + dur, G.slotFree[slot] + 0.05);
    const [ux, uy] = DV[b.d]; puff(g.x - ux * g.l / 2, g.y - uy * g.l / 2, 5);
  }
  G.slotFree[slot] = Infinity;
  busy(v.tArr + 0.2);
  AU.play(lift ? 'booster' : 'go'); AU.play('arrive', v.tArr - now);
  for (const nid of b.nbrs) {
    if (presentBefore[nid] && S.buses[nid].mystery && !G.revealed.has(nid)) { G.revealed.add(nid); G.V[nid].revealT = now + 0.1; }
  }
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
  for (const b of G.S.buses) {
    const v = G.V[b.id];
    if (v.phase === 'hidden' && isPresent(G.S, G.st, b.id)) { v.phase = 'park'; v.spawnT = now + 0.25; busy(now + 0.7); }
  }
}
function scheduleEvents(ev, now) {
  for (const e of ev) {
    if (e.t === 'board') {
      const v = G.V[e.id];
      const start = Math.max(now, G.tBoard, v.tArr);
      G.tBoard = start + (start - now > 1 ? 0.012 : 0.03); // catch up when the player taps quickly
      const w = { c: e.c, slot: e.slot, id: e.id, t0: start, t1: start + walkDur(e.slot), from: null };
      G.walkers.push(w);
      G.cev.push({ t: start, type: 'leave', i: e.qi, w });
      if (e.enter >= 0) G.cev.push({ t: start, type: 'enter', i: e.enter });
      v.fills.push(w.t1);
      if (e.qi % 3 === 0) AU.play('board', w.t1 - now);
      busy(w.t1);
    } else if (e.t === 'depart') {
      const v = G.V[e.id];
      const last = v.fills.length ? v.fills[v.fills.length - 1] : v.tArr;
      v.tDep = last + 0.25;
      G.slotFree[e.slot] = v.tDep + 0.45;
      AU.play('depart', v.tDep - now); busy(v.tDep + 0.5);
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
  sort: { name: 'Sort Queue', desc: 'Swaps up to 10 people on the loop for waiting passengers who match your bays.' },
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
    const n = SAVE.boosters[k] || 0, off = (k === 'bay' && G.extraUsed >= 2) || (k === 'undo' && !canUndo());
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
    if (G.extraUsed >= 2) { toast('No room for more bays'); return false; }
    st.bays.push(null); G.slotFree.push(0); G.extraUsed++; layout(); toast('Extra bay opened!');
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
    S.buses.forEach((b, i) => { b.c = h.colours[i]; }); S.queue = h.queue; S.hid = h.hid; prepQueue(S); G.moves = h.moves; G.revealed = new Set(h.revealed);
    rebuildVisuals(false); G.pendingEnd = null;
    return true;
  }
  if (k === 'lift') {
    if (freeBay(st) < 0) { toast('No free bay to lift into'); return false; }
    G.liftMode = true; setTip('Lift Out: tap any bus in the car park. Tap the button again to cancel.');
    return 'pending';
  }
  if (k === 'sort') {
    if (now < G.busyUntil - 0.05) { toast('Wait for everyone to settle'); return false; }
    const Q = S.queue, H = S.hid, cnt = new Array(8).fill(0), bo = [], win = [], rest = [];
    for (let i = 0; i < Q.length; i++) { const it = [Q[i], H[i]]; if (i >= st.tail) rest.push(it); else if (cnt[Q[i]]++ < st.m[Q[i]]) bo.push(it); else win.push(it); }
    const need = new Array(8).fill(0);
    for (const b of st.bays) if (b) need[b.c] += b.cap - b.fill;
    for (const [c] of win) need[c]--;
    let swaps = 0;
    for (let wi = win.length - 1; wi >= 0 && swaps < 10; wi--) {
      if (st.bays.some(b => b && b.c === win[wi][0])) continue;
      const ri = rest.findIndex(([c]) => need[c] > 0); if (ri < 0) break;
      need[rest[ri][0]]--; [win[wi], rest[ri]] = [rest[ri], win[wi]]; swaps++;
    }
    if (!swaps) { toast('Nobody waiting matches your bays'); return false; }
    const all = bo.concat(win, rest);
    S.queue = all.map(a => a[0]); S.hid = all.map(a => a[1]); prepQueue(S);
    st.m.fill(0); for (const [c] of bo) st.m[c]++;
    crowdReset();
    const ev = []; boardAll(S, st, ev); scheduleEvents(ev, now);
    toast(swaps + ' matching passenger' + (swaps === 1 ? '' : 's') + ' called onto the loop');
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
function busAt(x, y) {
  const S = G.S, px = (x - LAY.gx) / LAY.cell, py = (y - LAY.gy) / LAY.cell;
  let best = -1, bs = 0.2;
  for (const b of S.buses) {
    if (G.V[b.id].phase !== 'park') continue;
    const o = b.box, dx = px - o.x, dy = py - o.y;
    const along = Math.abs(dx * o.ux + dy * o.uy) - o.hl, perp = Math.abs(-dx * o.uy + dy * o.ux) - o.hw;
    const s = Math.max(along, perp);
    if (s < bs) { bs = s; best = b.id; }
  }
  return best;
}
cv.addEventListener('pointerdown', e => {
  AU.init();
  if (!G.active || !LAY || G.endShown || OV.classList.contains('show')) return;
  const r = cv.getBoundingClientRect(), id = busAt(e.clientX - r.left, e.clientY - r.top);
  if (id >= 0) { AU.play('click'); tapBus(id); }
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
  const T = TH();
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  if (!G.active || !G.S || !LAY || !BG) { ctx.fillStyle = T.bg; ctx.fillRect(0, 0, VW, VH); return; }
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(BG, 0, 0); ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  crowdTick(now, dt);
  for (let i = G.fx.length - 1; i >= 0; i--) { const f = G.fx[i]; if (now >= f.t) { const p = slotPos(f.slot); burst(p[0], p[1], f.c, 14); G.fx.splice(i, 1); } }
  drawPark(now); drawOut(now); drawQueue(now); drawWalkers(now); drawParts(dt); drawHint(now);
  if (G.pendingEnd && !G.endShown && now >= G.busyUntil + 0.35) showEnd();
}
function drawPark(now) {
  const { cell } = LAY, S = G.S, c = ctx;
  for (const t of S.tunnels) drawTunnel(t);
  if (G.liftMode) { c.fillStyle = 'rgba(253,224,71,.14)'; rr(c, LAY.gx - 1, LAY.gy - 1, LAY.gridW + 2, LAY.gridH + 2, 7); c.fill(); }
  for (const b of S.buses) {
    const v = G.V[b.id];
    if (v.phase !== 'park') continue;
    const g = busGeo(b), [dx, dy] = DV[b.d];
    let x = g.x, y = g.y, alpha = 1, sx = 1, sc = 1;
    if (v.bump) {
      const t = now - v.bump.t0, fw = 0.1 + v.bump.k * 0.035, back = 0.22;
      let off = 0;
      if (t < fw) off = easeIn(t / fw) * v.bump.dist; else if (t < fw + back) off = (1 - easeOut((t - fw) / back)) * v.bump.dist; else { v.bump = null; v.shake = now; }
      x += dx * off; y += dy * off;
    }
    if (v.shake && now - v.shake < 0.35) { const k = (now - v.shake) / 0.35, a = Math.sin(k * Math.PI * 7) * (1 - k) * cell * 0.07; x += -dy * a; y += dx * a; }
    if (v.jiggle && now > v.jiggle && now - v.jiggle < 0.25) { const k = (now - v.jiggle) / 0.25, a = Math.sin(k * Math.PI * 5) * (1 - k) * cell * 0.05; x += a; y += a * 0.5; }
    if (v.spawnT) {
      const k = clamp((now - v.spawnT) / 0.35, 0, 1);
      if (k < 1) { const t = S.tunnels[b.tunnel], tx = LAY.gx + t.x * cell, ty = LAY.gy + t.y * cell; x = lerp(tx, g.x, easeOut(k)); y = lerp(ty, g.y, easeOut(k)); alpha = k; }
    }
    if (v.revealT && now - v.revealT < 0.35) sx = Math.abs(Math.cos((now - v.revealT) / 0.35 * Math.PI)) || 0.02;
    if (v.pulse && now - v.pulse < 0.5) sc = 1 + Math.sin((now - v.pulse) / 0.5 * Math.PI) * 0.12;
    const hidden = b.mystery && (!G.revealed.has(b.id) || (v.revealT && now < v.revealT + 0.175));
    const locked = b.lock && !G.st.rem[S.keyOf[b.lock]] ? b.lock : 0;
    const frozen = b.frozen ? Math.max(0, b.frozen - G.st.exits) : 0;
    drawBus(ctx, x, y, g.w, g.l, g.rot, b.c, { mystery: hidden, lock: locked, key: b.key, frozen, alpha, sx, scale: sc, glow: G.liftMode });
  }
}
function drawTunnel(t) {
  const c = ctx, cell = LAY.cell, x = LAY.gx + t.x * cell, y = LAY.gy + t.y * cell;
  c.save(); c.translate(x, y); c.rotate(t.d * Math.PI / 4);
  c.fillStyle = '#3f3f46'; rr(c, -cell * 0.48, -cell * 0.48, cell * 0.96, cell * 0.96, cell * 0.14); c.fill();
  c.fillStyle = '#0b0b0f'; c.beginPath(); c.moveTo(-cell * 0.34, cell * 0.48); c.lineTo(-cell * 0.34, -cell * 0.05); c.arc(0, -cell * 0.05, cell * 0.34, Math.PI, 0); c.lineTo(cell * 0.34, cell * 0.48); c.closePath(); c.fill();
  c.strokeStyle = '#a1a1aa'; c.lineWidth = cell * 0.06; c.stroke();
  c.restore();
  const waiting = t.ids.filter(id => !G.st.rem[id] && !isPresent(G.S, G.st, id));
  if (waiting.length) {
    const nb = G.S.buses[waiting[0]], r = cell * 0.24, bx = x + cell * 0.3, by = y - cell * 0.32;
    c.fillStyle = '#fff'; c.beginPath(); c.arc(bx, by, r, 0, 7); c.fill(); c.strokeStyle = '#1f2937'; c.lineWidth = 1.5; c.stroke();
    drawSym(c, nb.c, bx, by, r * 0.62, PAL()[nb.c], 'rgba(0,0,0,.5)');
    c.fillStyle = '#fff'; c.font = '900 ' + Math.round(cell * 0.26) + 'px system-ui,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineWidth = 3; c.strokeStyle = '#111'; c.strokeText('×' + waiting.length, x - cell * 0.08, y + cell * 0.24); c.fillText('×' + waiting.length, x - cell * 0.08, y + cell * 0.24);
  }
}
// The crowd: everyone still waiting, spaced along the winding queue path.
function drawQueue(now) {
  const c = ctx, S = G.S, Q = S.queue, s = LAY.sp * 1.2, f = LAY.qPath.inf, cap = f.cols * f.rows;
  // the waiting crowd in the middle (mystery passengers stay hidden until they step onto the loop)
  const last = Math.min(Q.length, G.visTail + cap + 1);
  for (let i = last - 1; i >= G.visTail; i--) {
    const w = i - G.waitF; if (w > cap - 0.5) continue;
    const [x, y] = infieldPos(w);
    drawPassenger(c, x, y - s * 0.15 + (G.qMoving ? 0 : Math.sin(now * 2 + i * 1.3) * 0.6), s, Q[i], S.hid[i], 1, now * 9 + i, G.qMoving, i % 2 ? 1 : -1);
  }
  // the line walking round the loop, drawn back to front
  const items = G.loopIdx.map(i => {
    let [x, y, fc] = loopPos(G.rk.get(i));
    const ea = G.enterAt.get(i);
    if (ea) { const k = (now - ea.t) / 0.5; if (k < 1) { x = lerp(ea.from[0], x, easeIO(k)); y = lerp(ea.from[1], y, easeIO(k)); } else G.enterAt.delete(i); }
    return { i, x, y, fc };
  }).sort((a, b) => a.y - b.y);
  for (const p of items) drawPassenger(c, p.x, p.y - s * 0.2, s, Q[p.i], false, 1, G.rot / (LAY.sp * 0.42) + p.i * 0.8, true, p.fc);
  const left = Q.length - G.st.qi, more = Q.length - G.visTail - cap;
  c.font = '800 12px system-ui,sans-serif'; c.textAlign = 'right'; c.textBaseline = 'top';
  const label = left + ' waiting' + (more > 0 ? ' (+' + more + ' out of sight)' : '');
  const tw = c.measureText(label).width;
  c.fillStyle = 'rgba(255,255,255,.88)'; rr(c, VW - tw - 22, 4, tw + 14, 18, 9); c.fill();
  c.fillStyle = '#14212e'; c.fillText(label, VW - 15, 7);
}
function drawOut(now) {
  const S = G.S, c = ctx;
  for (const b of S.buses) {
    const v = G.V[b.id];
    if (v.phase !== 'out' || now > v.tDep + 1.2) continue;
    const [bx, by] = slotPos(v.slot), bw = bayBusW(), bl = bayBusL(b.len);
    let x, y, rot, w = bw, l = bl, alpha = 1, sc = 1, seats = true;
    const fill = v.fills.filter(t => t <= now).length;
    if (now < v.tArr && v.lift) {
      const g = v.geo;
      if (now < v.t1) { const k = clamp((now - v.t0) / (v.t1 - v.t0), 0, 1); x = g.x; y = lerp(g.y, v.exit[1], easeOut(k)); sc = 1 + 0.18 * k; w = g.w; l = g.l; rot = g.rot; seats = false; }
      else {
        const k = easeIO(clamp((now - v.t1) / (v.tArr - v.t1), 0, 1)), [sx, sy] = v.exit, cx2 = (sx + bx) / 2, cy2 = Math.min(sy, by) - LAY.cell * 2;
        x = (1 - k) * (1 - k) * sx + 2 * (1 - k) * k * cx2 + k * k * bx; y = (1 - k) * (1 - k) * sy + 2 * (1 - k) * k * cy2 + k * k * by;
        let r0 = g.rot; while (r0 > Math.PI) r0 -= Math.PI * 2;
        rot = lerp(r0, 0, k); w = lerp(g.w, bw, k); l = lerp(g.l, bl, k); sc = 1.18 - 0.18 * k; seats = k > 0.7;
      }
    } else if (now < v.tArr && v.route) {
      const g = v.geo, rt = v.route, k = clamp((now - v.t0) / (v.tArr - v.t0), 0, 1);
      const s = rt.L * easeIO(k);
      [x, y] = pathAt(rt, s);
      rot = s < 2 ? g.rot : pathRot(rt, s, LAY.rw * 0.45);
      const m = clamp((s / rt.L - 0.72) / 0.28, 0, 1);
      w = lerp(g.w, bw, m); l = lerp(g.l, bl, m); seats = m > 0.6;
      if (Math.random() < 0.05) { const [ux, uy] = [Math.sin(rot), -Math.cos(rot)]; puff(x - ux * l / 2, y - uy * l / 2, 1); }
    } else if (now < v.tDep) {
      x = bx; y = by; rot = 0;
      const ta = now - v.tArr; if (ta < 0.3) y -= Math.sin(ta / 0.3 * Math.PI) * 4;
      if (v.fills.length && now - v.fills[v.fills.length - 1] < 0.12 && fill > 0) sc = 1.03;
    } else {
      // full: reverse out onto the road, turn and drive off-screen
      const t = now - v.tDep, side = bx < VW / 2 ? -1 : 1, ex = side < 0 ? -LAY.cell * 4 : VW + LAY.cell * 4;
      if (t < 0.35) { x = bx; y = lerp(by, LAY.roadY, easeIO(t / 0.35)); rot = 0; }
      else { const k = clamp((t - 0.35) / 0.8, 0, 1); x = lerp(bx, ex, easeIn(k)); y = LAY.roadY; rot = lerp(0, side * Math.PI / 2, clamp(k / 0.2, 0, 1)); }
    }
    drawBus(c, x, y, w, l, rot, b.c, { seats, fill, cap: b.cap, alpha, scale: sc, mystery: false });
  }
}
function drawWalkers(now) {
  const c = ctx, s = LAY.sp * 1.2, gate = QF();
  G.walkers = G.walkers.filter(w => now <= w.t1);
  for (const w of G.walkers) {
    if (now < w.t0) continue;
    const k = clamp((now - w.t0) / (w.t1 - w.t0), 0, 1), from = w.from || gate, [tx, ty] = slotPos(w.slot);
    const door = ty - bayBusL(G.S.buses[w.id].len) * 0.3;
    // via the gate, then down into the bus
    let x, y;
    if (k < 0.5) { const q = easeIn(k / 0.5); x = lerp(from[0], gate[0], q); y = lerp(from[1], gate[1], q); }
    else { const q = easeOut((k - 0.5) / 0.5); x = lerp(gate[0], tx, q); y = lerp(gate[1], door, q); }
    drawPassenger(c, x, y - s * 0.2, s * (1 - 0.3 * k), w.c, false, k > 0.85 ? (1 - k) / 0.15 : 1, (now - w.t0) * 24, true, (k < 0.5 ? gate[0] - from[0] : tx - gate[0]) >= 0 ? 1 : -1);
  }
}
function drawParts(dt) {
  const c = ctx;
  for (const p of G.parts) { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; if (p.c >= 0) p.vy += 420 * dt; else p.r += dt * 8; }
  G.parts = G.parts.filter(p => p.t < p.life);
  for (const p of G.parts) {
    const a = 1 - p.t / p.life;
    if (p.c < 0) { c.globalAlpha = a * 0.45; c.fillStyle = '#e5e7eb'; c.beginPath(); c.arc(p.x, p.y, p.r, 0, 7); c.fill(); }
    else { c.globalAlpha = a; c.fillStyle = PAL()[p.c]; c.fillRect(p.x - p.r, p.y - p.r, p.r * 2, p.r * 2); }
  }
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
  if (G.extraUsed < 2) add('bay', 'Open one more bay');
  if (canUndo()) add('undo', 'Take back your last move');
  add('sort', 'Call matching passengers onto the loop');
  if (!full) { add('lift', 'Lift any bus out'); add('shuffle', 'Change the car park colours'); }
  showOv('<div class="card"><h2>Traffic Jam!</h2><p>' + (full ? 'Every bay is full and nobody walking the loop matches those buses.' : 'No bus can drive out right now.') + '</p>' +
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
  if (!lv.daily) prefetchLevel(G.num + 1);
}

// ---------- Screens ----------
function showOv(html, full) { OV.innerHTML = html; OV.className = 'show' + (full ? ' full' : ''); }
function hideScreen() { OV.className = ''; OV.innerHTML = ''; }
const INTROS = {
  basics: ['How to play', 'Tap a bus to drive it out of the car park the way its arrow points. It goes round to a boarding bay, and passengers of the same colour walking round the loop hop on. Board everyone to win!'],
  sizes: ['Bus sizes', 'Buses come in three sizes: small with 12 seats, medium with 18 and large with 30.'],
  barrier: ['Barriers', 'Cones never move. Buses can\'t drive through them, so plan a different order.'],
  mystery: ['Mystery buses', 'Grey buses hide their colour. It is revealed when a bus next to them drives away.'],
  lock: ['Locked buses', 'A padlocked bus can\'t move until the bus carrying the matching numbered key has left the car park.'],
  frozen: ['Frozen buses', 'Ice holds this bus in place. The number shows how many other buses must leave before it thaws.'],
  tunnel: ['Tunnels', 'A tunnel sends out a new bus whenever the space in front of it is clear. The bubble shows the colour coming next.'],
  bays4: ['Fewer bays', 'This level only has 4 boarding bays. Use them wisely!'],
  mysteryPass: ['Mystery passengers', 'Some people in the waiting crowd are hidden. You see their colour once they step onto the loop.'],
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
  setTimeout(() => getLevelAsync(n, lv => {
    if (G.mode !== 'level' || G.num !== n) return;
    if (!lv) { showOv('<div class="card"><h2>Sorry</h2><p>That level could not be built.</p><button class="btn" data-act="home">Home</button></div>'); return; }
    G.lv = lv; runIntros(featuresOf(lv), () => { beginLevel(); prefetchLevel(n + 1); });
  }), 40);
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
