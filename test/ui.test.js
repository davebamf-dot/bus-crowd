// Plays levels in headless Chromium using the solver's moves, checks for errors and network use.
const { chromium, devices } = require('playwright');
const path = require('path');
const SHOTS = process.env.SHOTS || '/tmp';
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  const page = await ctx.newPage();
  const errors = [], requests = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('request', r => { if (!r.url().startsWith('file:') && !r.url().startsWith('data:')) requests.push(r.url()); });
  await page.goto('file://' + path.resolve(__dirname, '../index.html'));
  await page.waitForTimeout(400);
  await page.screenshot({ path: SHOTS + '/home.png' });
  // Tap a bus at its canvas position, as a player would.
  async function tapBus(id) {
    const pt = await page.evaluate(id => { const g = busGeo(G.S.buses[id]); const r = cv.getBoundingClientRect(); return [r.left + g.x, r.top + g.y]; }, id);
    await page.mouse.click(pt[0], pt[1]);
  }
  async function playLevel(n, shot) {
    await page.evaluate(n => startLevel(n), n);
    for (let i = 0; i < 20; i++) { await page.waitForTimeout(150); const s = await page.evaluate(() => { const b = document.querySelector('[data-act=introNext]'); if (b) b.click(); return G.active; }); if (s) break; }
    if (shot) await page.screenshot({ path: SHOTS + '/level' + n + '.png' });
    for (let step = 0; step < 80; step++) {
      const st = await page.evaluate(() => ({ end: G.pendingEnd, busy: nowS() < G.busyUntil }));
      if (st.end) break;
      const id = await page.evaluate(() => makeSolver(G.S, 50000).firstMove(G.st));
      if (id == null || id < 0) { errors.push('no solver move on level ' + n); break; }
      await tapBus(id);
      await page.waitForTimeout(120);
      if (shot && step === 3) await page.screenshot({ path: SHOTS + '/level' + n + '-mid.png' });
    }
    for (let w = 0; w < 40; w++) { await page.waitForTimeout(250); if (await page.evaluate(() => G.endShown)) break; }
    await page.waitForTimeout(800);
    const res = await page.evaluate(() => ({ unlocked: SAVE.unlocked, coins: SAVE.coins, stars: SAVE.stars[G.num], end: G.pendingEnd, moves: G.moves, min: G.S.n, card: OV.innerText.replace(/\n+/g,' / ').slice(0, 90) }));
    if (shot) await page.screenshot({ path: SHOTS + '/level' + n + '-end.png' });
    return res;
  }
  for (const n of [1, 3, 5, 10, 12]) console.log('level', n, JSON.stringify(await playLevel(n, n === 5 || n === 10)));
  // A late level with every obstacle type
  console.log('level 101', JSON.stringify(await playLevel(101, true)));
  // Force a jam on level 10 by bringing out badly chosen buses
  await page.evaluate(() => startLevel(10)); await page.waitForTimeout(600);
  await page.evaluate(() => { const b = document.querySelector('[data-act=introNext]'); if (b) b.click(); });
  await page.waitForTimeout(300);
  for (let k = 0; k < 6; k++) {
    const id = await page.evaluate(() => { const mv = legalMoves(G.S, G.st); const front = G.S.queue[G.st.qi]; const bad = mv.filter(i => G.S.buses[i].c !== front && G.S.buses[i].c !== 0); return bad.length ? bad[0] : (mv[0] ?? -1); });
    if (id < 0) break; await tapBus(id); await page.waitForTimeout(150);
  }
  await page.waitForTimeout(2500);
  console.log('jam test', await page.evaluate(() => G.pendingEnd + ' | ' + OV.innerText.replace(/\n+/g, ' / ').slice(0, 160)));
  await page.screenshot({ path: SHOTS + '/jam.png' });
  // Use Extra Bay from the jam screen
  await page.evaluate(() => { const b = document.querySelector('[data-arg=bay]'); if (b) b.click(); });
  await page.waitForTimeout(400);
  console.log('after extra bay', await page.evaluate(() => JSON.stringify({ end: G.pendingEnd, bays: G.st.bays.length, boosters: SAVE.boosters.bay })));
  await page.evaluate(() => mapScreen()); await page.waitForTimeout(300); await page.screenshot({ path: SHOTS + '/map.png' });
  await page.evaluate(() => shopScreen('skins')); await page.waitForTimeout(300); await page.screenshot({ path: SHOTS + '/shop.png' });
  await page.evaluate(() => { SAVE.settings.cb = true; startLevel(45); }); await page.waitForTimeout(1500);
  await page.evaluate(() => document.querySelectorAll('[data-act=introNext]').forEach(b => b.click())); await page.waitForTimeout(300);
  await page.evaluate(() => { const b = document.querySelector('[data-act=introNext]'); if (b) b.click(); }); await page.waitForTimeout(300);
  await page.evaluate(() => { const b = document.querySelector('[data-act=introNext]'); if (b) b.click(); }); await page.waitForTimeout(300);
  await page.screenshot({ path: SHOTS + '/cb45.png' });
  console.log('saved', await page.evaluate(() => localStorage.getItem('bus-crowd-save-v1').slice(0, 120)));
  console.log('errors', errors.length ? errors : 'none');
  console.log('network requests', requests.length ? requests : 'none');
  await browser.close();
})();
