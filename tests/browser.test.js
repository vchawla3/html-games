// Browser tests: serve the site the way GitHub Pages does, open every page in Chromium, and check that
//   - the page makes no network request other than loading itself (the no-network mandate, at runtime),
//   - nothing is logged to the console as an error (this includes Content-Security-Policy violations),
//   - the ?test self-test passes and the layout fits a phone screen,
//   - each game can be played through its real buttons.
// Needs Playwright with Chromium: npm ci && npx playwright install chromium
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { ROOT } = require('./helpers/load-game');

const GAMES = ['blackjack', 'three-card-poker', 'baccarat', 'craps', 'holdem'];
let server, base, browser;

test.before(async () => {
  server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(ROOT, p);
    const deployable = file.startsWith(ROOT + path.sep) && p.endsWith('.html') && !/\/(src|tests|node_modules)\//.test(p);
    if (!deployable || !fs.existsSync(file)) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch();
});
test.after(async () => { if (browser) await browser.close(); if (server) server.close(); });

// Open a page in a fresh phone-sized context and record every request and error.
async function open(url, viewport = { width: 390, height: 844 }) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, isMobile: viewport.width < 600, hasTouch: viewport.width < 600 });
  const page = await context.newPage();
  const requests = [], errors = [];
  page.on('request', r => requests.push(r.url()));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(base + url);
  const done = async (alsoVisited = []) => {
    const own = new Set(requests.map(u => new URL(u).pathname));
    const allowed = new Set([url, ...alsoVisited].map(u => new URL(base + u).pathname));
    const others = [...own].filter(p => !allowed.has(p));
    await context.close();
    assert.deepEqual(errors, [], `console errors on ${url}`);
    assert.deepEqual(others, [], `${url} requested other resources`);
  };
  return { page, done };
}
async function noSideScroll(page, what) {
  const { sw, w } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }));
  assert.ok(sw <= w, `${what} scrolls sideways: ${sw} > ${w}`);
}

test('landing page links to every game and loads nothing else', async () => {
  const { page, done } = await open('');
  for (const g of GAMES) assert.equal(await page.locator(`a[href="${g}/"]`).count(), 1, g);
  await noSideScroll(page, 'landing page');
  await page.click('a[href="craps/"]');
  await page.waitForURL(/craps\/$/);
  assert.match(await page.title(), /Craps/);
  await done(['craps/']);
});

for (const g of GAMES) {
  test(`${g}: ?test self-test passes in the browser`, async () => {
    const { page, done } = await open(`${g}/?test`);
    assert.match(await page.title(), /^PASS/);
    assert.match(await page.textContent('#testResult'), /^PASS/);
    await done();
  });

  test(`${g}: fits small phones and desktops`, async () => {
    for (const viewport of [{ width: 360, height: 640 }, { width: 1280, height: 800 }]) {
      const { page, done } = await open(`${g}/`, viewport);
      await noSideScroll(page, `${g} at ${viewport.width}px`);
      const bar = await page.locator('#bar').boundingBox();
      assert.ok(bar && bar.y + bar.height <= viewport.height + 1, `${g}: action bar is off screen at ${viewport.width}x${viewport.height}`);
      await done();
    }
  });
}

test('blackjack: play rounds by tapping', async () => {
  const { page, done } = await open('blackjack/?seed=browser');
  await page.evaluate(() => BJ.headless());
  for (let round = 0; round < 4; round++) {
    await page.click('[data-chip]');
    await page.click('[data-act="deal"]');
    for (let guard = 0; guard < 20; guard++) {
      await page.waitForFunction(() => !BJ.S.busy || BJ.S.phase === 'bet');
      const phase = await page.evaluate(() => BJ.S.phase);
      if (phase === 'bet') break;
      if (phase === 'insurance') { await page.click('[data-act="decline"]'); continue; }
      if (phase === 'player') { await page.click('#bHint'); const a = await page.evaluate(() => BJ.S.hint.action); await page.click(`[data-act="${a}"]`); }
    }
    assert.equal(await page.evaluate(() => BJ.S.phase), 'bet');
  }
  await page.click('#bStats');
  assert.match(await page.textContent('#sheet'), /Hints used/);
  await done();
});

test('three card poker: bet, look, play or fold', async () => {
  const { page, done } = await open('three-card-poker/?seed=browser');
  await page.evaluate(() => TCP.headless());
  await page.click('[data-chip]');
  await page.click('[data-spot="pp"]');
  await page.click('[data-chip]');
  for (let round = 0; round < 5; round++) {
    await page.click('[data-act="deal"]');               // bets carry over between rounds
    await page.waitForSelector('[data-act="play"]:not([disabled])');
    await page.click('#bHint');
    const hint = await page.textContent('#hinttxt');
    assert.match(hint, /Q-6-4/);
    await page.click(`[data-act="${round % 2 ? 'fold' : 'play'}"]`);
    await page.waitForSelector('[data-act="deal"]');
    assert.match(await page.textContent('#dealer .total'), /high|Pair|Flush|Straight|Three/);
  }
  assert.equal(await page.evaluate(() => TCP.S.session.rounds), 5);
  await done();
});

test('baccarat: bet from the hint, call the draws', async () => {
  const { page, done } = await open('baccarat/?seed=browser');
  await page.evaluate(() => BACCARAT.headless());
  await page.click('#bHint');
  assert.match(await page.textContent('#hinttxt'), /Banker alone/);
  await page.click('.spot.ring');
  await page.click('[data-chip]');
  for (let round = 0; round < 5; round++) {
    await page.click('[data-act="deal"]');               // bets carry over between rounds
    assert.match(await page.textContent('#banner'), /^Optimal/);
    for (let guard = 0; guard < 3; guard++) {
      await page.waitForFunction(() => !BACCARAT.S.busy);
      if (await page.evaluate(() => BACCARAT.S.phase) === 'bet') break;
      await page.click('#bHint');
      const a = await page.evaluate(() => BACCARAT.S.hint.action);
      await page.click(`[data-act="${a}"]`);
    }
    await page.waitForSelector('[data-act="deal"]');
    assert.match(await page.textContent('#result'), /wins|Tie/);
  }
  assert.equal(await page.evaluate(() => BACCARAT.S.session.rounds), 5);
  await page.click('#bSet');
  assert.match(await page.textContent('#sheet'), /Drawing rules/);
  await done();
});

test('craps: line bet, odds from the hint, rolls', async () => {
  const { page, done } = await open('craps/?seed=browser');
  await page.evaluate(() => CRAPS.headless());
  await page.click('[data-bet="pass"]');
  assert.match(await page.textContent('#banner'), /^Optimal/);
  for (let i = 0; i < 12; i++) {
    await page.click('#bHint');
    const key = await page.evaluate(() => CRAPS.S.hint.key);
    if (key === 'roll') await page.click('[data-act="roll"]');
    else await page.click(`[data-bet="${key}"]`);
    await page.waitForFunction(() => !CRAPS.S.busy);
  }
  await page.click('[data-bet="any7"]');
  assert.match(await page.textContent('#banner'), /^Not optimal/);
  await page.click('[data-act="undo"]');
  const s = await page.evaluate(() => ({ rolls: CRAPS.S.session.rolls, bal: CRAPS.S.balance, on: CRAPS.onTable(), net: CRAPS.S.session.net }));
  assert.ok(s.rolls > 0);
  assert.equal(s.bal + s.on, 100000 + s.net);
  await page.click('#bSet');
  assert.match(await page.textContent('#sheet'), /House edge|house edge/);
  await done();
});

test("hold'em: play hands against the bots", async () => {
  const { page, done } = await open('holdem/?seed=browser');
  await page.evaluate(() => HOLDEM.headless());
  let decisions = 0;
  for (let hand = 0; hand < 4; hand++) {
    await page.click('[data-act="deal"]');
    for (let guard = 0; guard < 30; guard++) {
      await page.waitForFunction(() => ['player', 'done'].includes(HOLDEM.S.phase) && !HOLDEM.S.busy, null, { timeout: 30000 });
      if (await page.evaluate(() => HOLDEM.S.phase) === 'done') break;
      await page.click('#bHint');
      const a = await page.evaluate(() => HOLDEM.S.hint.action);
      await page.click(a === 'raise' ? '[data-act="raise"]' : `[data-act="${a}"]`);
      decisions++;
    }
    assert.equal(await page.evaluate(() => HOLDEM.S.phase), 'done');
  }
  assert.ok(decisions > 0);
  const total = await page.evaluate(() => HOLDEM.S.players.reduce((a, p) => a + p.stack, 0));
  assert.equal(total % 100, 0);
  await done();
});
