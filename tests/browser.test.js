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

const GAMES = ['blackjack', 'three-card-poker', 'baccarat', 'craps', 'roulette', 'holdem'];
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

test('blackjack: Why? explains each decision and links to bjtheorem.com in a new tab, and fits a small phone', async () => {
  const { page, done } = await open('blackjack/?seed=why', { width: 360, height: 640 });
  await page.evaluate(() => BJ.headless());
  assert.ok(await page.isHidden('#bWhy'), 'nothing to explain before a decision');
  assert.doesNotMatch(await page.textContent('#rules'), /LS/, 'late surrender is off by default');
  await page.click('#bSet');
  assert.equal(await page.textContent('[data-set="1"].on'), 'Off', 'Late surrender setting shows Off');
  await page.click('[data-close]');
  let checked = 0;
  for (let round = 0; round < 6 && checked < 3; round++) {
    await page.click('[data-chip]');
    await page.click('[data-act="deal"]');
    for (let guard = 0; guard < 20; guard++) {
      await page.waitForFunction(() => !BJ.S.busy || BJ.S.phase === 'bet');
      const phase = await page.evaluate(() => BJ.S.phase);
      if (phase === 'bet') break;
      if (phase === 'insurance') { await page.click('[data-act="decline"]'); continue; }
      const act = await page.evaluate(() => { const h = BJ.S.hands[BJ.S.active]; return BJ.resolve(h.cards, BJ.S.dealer.cards[0], BJ.ctxFor(h)).action; });
      await page.click(`[data-act="${act}"]`);
      await page.waitForFunction(() => !BJ.S.busy || BJ.S.phase === 'bet');
      assert.ok(await page.isVisible('#bWhy'), 'Why? after every decision');
      if (checked === 0) { assert.ok(await page.isHidden('#why'), 'closed until asked'); await page.click('#bWhy'); }
      assert.ok(await page.isVisible('#why'), 'stays open for later decisions');
      const w = await page.evaluate(() => {
        const a = document.getElementById('whylink'), r = id => document.getElementById(id).getBoundingClientRect();
        const bottom = sel => Math.max(0, ...[...document.querySelectorAll(sel)].filter(e => e.offsetParent).map(e => e.getBoundingClientRect().bottom));
        return { note: document.getElementById('whynote').textContent, want: BJ.S.banner.why, href: a.href, target: a.target, rel: a.rel, text: a.textContent,
          expanded: document.getElementById('bWhy').getAttribute('aria-expanded'),
          handsBottom: bottom('#player > *'), bannerTop: r('banner').top, dealerBottom: bottom('#dealer > *'), shoeTop: r('shoebar').top, barBottom: r('bar').bottom };
      });
      assert.equal(w.note, w.want.note);
      assert.ok(w.note.length > 40, 'a written explanation');
      assert.equal(w.href, w.want.link.url);
      assert.match(w.href, /^https:\/\/bjtheorem\.com\/(hands|soft|pairs)/);
      assert.equal(w.target, '_blank');
      assert.equal(w.rel, 'noopener noreferrer');
      assert.match(w.text, /bjtheorem\.com/);
      assert.equal(w.expanded, 'true');
      assert.ok(w.handsBottom <= w.bannerTop + 1 && w.dealerBottom <= w.shoeTop + 1, `the open panel overlaps the table: ${JSON.stringify(w)}`);
      assert.ok(w.barBottom <= 641, 'action bar stays on screen');
      checked++;
    }
  }
  assert.ok(checked >= 3, `checked ${checked} decisions`);
  await page.click('#bWhy');
  assert.ok(await page.isHidden('#why'), 'Why? closes the panel again');
  await done();
});

test('blackjack: the panel says when the linked page leads with another play, and still fits', async () => {
  for (const viewport of [{ width: 360, height: 640 }, { width: 1280, height: 800 }]) {
    const { page, done } = await open('blackjack/', viewport);
    // Default table (dealer hits soft 17): soft 18 vs 2 doubles, but the page leads with Stand.
    await page.evaluate(() => { BJ.headless(); const q = 'A 2 7 10 5 10'.split(' '); BJ.Shoe.draw = () => ({ r: q.shift(), s: 1 }); });
    await page.click('[data-chip]');
    await page.click('[data-act="deal"]');
    await page.waitForFunction(() => BJ.S.phase === 'player' && !BJ.S.busy);
    await page.click('[data-act="double"]');
    await page.waitForFunction(() => BJ.S.phase === 'bet');
    await page.click('#bWhy');
    assert.match(await page.textContent('#whycaveat'), /The page shows Stand, for a dealer who stands on soft 17\. At this table: Double\./);
    assert.equal(await page.getAttribute('#whylink', 'href'), 'https://bjtheorem.com/soft/soft-18');
    const w = await page.evaluate(() => {
      const bottom = sel => Math.max(...[...document.querySelectorAll(sel)].filter(e => e.offsetParent).map(e => e.getBoundingClientRect().bottom));
      const r = id => document.getElementById(id).getBoundingClientRect();
      return { player: bottom('#player > *'), banner: r('banner').top, dealer: bottom('#dealer > *'), shoe: r('shoebar').top, bar: r('bar').bottom };
    });
    assert.ok(w.player <= w.banner + 1 && w.dealer <= w.shoe + 1 && w.bar <= viewport.height + 1, `overlap at ${viewport.width}x${viewport.height}: ${JSON.stringify(w)}`);
    await done();
  }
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

test('roulette: outside and two-tap inside bets, hints, spins', async () => {
  const { page, done } = await open('roulette/?seed=browser');
  await page.evaluate(() => ROULETTE.headless());
  await page.click('[data-bet="red"]');
  assert.match(await page.textContent('#banner'), /^Optimal/);
  await page.click('[data-mode="split"]');
  await page.click('[data-num="17"]');
  assert.equal(await page.locator('.cell.partner').count(), 4);
  await page.click('[data-num="20"]');
  assert.equal(await page.locator('.mk').count(), 1, 'the split chip is drawn on the line');
  await page.click('[data-act="spin"]');
  await page.waitForFunction(() => !ROULETTE.S.busy);
  assert.match(await page.textContent('#pocket'), /^(\d+|00)$/);
  for (let i = 0; i < 8; i++) {
    await page.click('#bHint');
    const key = await page.evaluate(() => ROULETTE.S.hint.key);
    if (key === 'spin') await page.click('[data-act="spin"]');
    else if (key === 'rebuy') await page.click('[data-act="rebuy"]');
    else await page.click(`[data-bet="${key}"]`);
    await page.waitForFunction(() => !ROULETTE.S.busy);
  }
  await page.click('[data-act="rebet"]');
  assert.ok(await page.evaluate(() => ROULETTE.onTable()) > 0);
  // La partage makes straight-up bets cost more than even-money ones.
  await page.click('#bSet');
  await page.click('#sheet [data-set="1"][data-opt="1"]');
  assert.match(await page.textContent('#sheet'), /la partage/);
  await page.click('#sheet [data-close]');
  await page.click('[data-mode="straight"]');
  await page.click('[data-num="7"]');
  assert.match(await page.textContent('#banner'), /^Not optimal/);
  const s = await page.evaluate(() => ({ spins: ROULETTE.S.session.spins, bal: ROULETTE.S.balance, on: ROULETTE.onTable(), net: ROULETTE.S.session.net }));
  assert.ok(s.spins > 0);
  assert.equal(s.bal + s.on, 100000 + s.net);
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
