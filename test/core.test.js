const C = require('../src/core.js');
const t0 = Date.now();
for (let n = 1; n <= 10; n++) {
  const s = Date.now();
  const lv = C.handLevel(n);
  console.log('hand', n, 'buses', lv.metrics.minMoves, 'minBays', lv.metrics.minBays, 'jam', lv.metrics.jamRate.toFixed(2), 'tier', lv.tier, 'target', lv.target, (Date.now()-s)+'ms');
}
const from = +(process.argv[2]||11), to = +(process.argv[3]||60);
const stats = {match:0, miss:[]};
let worst = 0;
for (let L = from; L <= to; L++) {
  const s = Date.now();
  const lv = C.generateLevel(L);
  const ms = Date.now()-s; worst = Math.max(worst, ms);
  const m = lv.metrics;
  if (lv.tier === lv.target) stats.match++; else stats.miss.push(L+':'+lv.target+'->'+lv.tier);
  console.log('L'+L, lv.w+'x'+lv.h, 'buses', m.minMoves, 'col', m.colours, 'bays', m.bays, 'minBays', m.minBays, 'jam', m.jamRate.toFixed(2), lv.tier, lv.target!==lv.tier?'(target '+lv.target+')':'', ms+'ms');
}
console.log('matched', stats.match, 'of', to-from+1, 'misses', stats.miss.join(' '), 'worst', worst+'ms', 'total', (Date.now()-t0)+'ms');
// determinism
const a = JSON.stringify(C.generateLevel(37).queue), b = JSON.stringify(C.generateLevel(37).queue);
console.log('deterministic', a===b);
