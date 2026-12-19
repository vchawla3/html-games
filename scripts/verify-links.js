#!/usr/bin/env node
// Verify bjtheorem.com hand links for every hand the blackjack trainer can produce.
//
//   node scripts/verify-links.js index                 # list every hand link on https://bjtheorem.com/hands
//   node scripts/verify-links.js check [--pattern P]   # request every URL and check the page is that hand
//   node scripts/verify-links.js check --game          # use getReasoningUrl from blackjack/index.html itself
//   node scripts/verify-links.js links                 # write blackjack/src/links.json from link-results/site.json
//   options: --only hard|soft|pair, --ups 10,A, --delay ms, --out tag (results file suffix)
//   Node's fetch ignores HTTPS_PROXY unless NODE_USE_ENV_PROXY=1 is set (Node >= 22.21).
//
// Hands: hard 4-21, soft 13-21, pairs 2,2 to A,A (10,10 included), each against dealer 2-10 and A.
// A URL passes only if it answers 200 at that same URL (no redirect to another page) AND the page's
// <title> or <h1> names the same hand and dealer card (or, for a one-page-per-hand URL, names the hand and
// shows a row for that upcard). Results go to scripts/link-results/<tag>.json and .md. Requests are sequential with a delay (--delay ms, default 400).
const fs = require('fs');
const path = require('path');

const BASE = 'https://bjtheorem.com';
const ROOT = path.join(__dirname, '..');
const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf('--' + name); return i < 0 ? dflt : args[i + 1]; };
const DELAY = +opt('delay', 400);
const sleep = ms => new Promise(r => setTimeout(r, ms));

const UPS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'A'];
const PAIRS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'A'];
const span = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

// Every hand the trainer can produce, as the cards that make it (the trainer's own Hand logic needs cards).
function allHands() {
  const out = [];
  for (const t of span(4, 21)) out.push({ kind: 'hard', total: t, cards: hardCards(t) });
  for (const t of span(13, 21)) out.push({ kind: 'soft', total: t, cards: ['A', String(t - 11)] });
  for (const p of PAIRS) out.push({ kind: 'pair', rank: p, total: p === 'A' ? 12 : 2 * +p, cards: [p, p] });
  for (const h of out) h.key = h.kind === 'pair' ? `pair-${h.rank}` : `${h.kind}-${h.total}`;   // same keys as links.json
  return out;
}
// Two or three non-pair, ace-free cards that make a hard total (hard 4 is only reachable as 2,2 played as a total).
function hardCards(t) {
  if (t === 4) return ['2', '2'];
  if (t <= 11) return ['2', String(t - 2)];
  if (t <= 19) return ['10', String(t - 10)];
  return ['10', '5', String(t - 15)];
}
const handLabel = h => h.kind === 'pair' ? `Pair ${h.rank},${h.rank}` : `${h.kind === 'hard' ? 'Hard' : 'Soft'} ${h.total}`;

// Candidate URL patterns, picked with --pattern. Upcards are written 2-10 and "a" unless a variant says otherwise.
const up_ = up => up.toLowerCase();
const pairWord = r => r === 'A' ? 'aces' : `${r}s`;
const PATTERNS = {
  // One page per hand AND upcard for every hand, as the known example /hands/hard-13-vs-3.
  'per-upcard': (h, up) => `${BASE}/hands/${h.kind === 'pair' ? `pair-${pairWord(h.rank)}` : `${h.kind}-${h.total}`}-vs-${up_(up)}`,
  // Naming variants tried for the categories that fail above.
  'soft-a7': (h, up) => `${BASE}/hands/a${h.total - 11}-vs-${up_(up)}`,
  'soft-soft-a7': (h, up) => `${BASE}/hands/soft-a${h.total - 11}-vs-${up_(up)}`,
  'soft-dir': (h, up) => `${BASE}/soft/soft-${h.total}-vs-${up_(up)}`,
  'pair-n': (h, up) => `${BASE}/hands/pair-${h.rank.toLowerCase()}-vs-${up_(up)}`,
  'pair-n-n': (h, up) => `${BASE}/hands/${h.rank.toLowerCase()}-${h.rank.toLowerCase()}-vs-${up_(up)}`,
  'pairs-total': (h, up) => `${BASE}/hands/pairs-${h.total}-vs-${up_(up)}`,
  'pair-dir': (h, up) => `${BASE}/pairs/pair-${pairWord(h.rank)}-vs-${up_(up)}`,
  'up-t-ace': (h, up) => `${BASE}/hands/${h.kind}-${h.total}-vs-${up === '10' ? 't' : up === 'A' ? 'ace' : up}`,
  'up-11': (h, up) => `${BASE}/hands/${h.kind}-${h.total}-vs-${up === 'A' ? '11' : up}`,
  // What the site actually has (from /hands, /soft, /pairs and /sitemap.xml): hard 9-16 per upcard,
  // soft 13-20 and every pair as one page per hand covering all upcards, nothing else.
  'site': (h, up) =>
    h.kind === 'hard' && h.total >= 9 && h.total <= 16 ? `${BASE}/hands/hard-${h.total}-vs-${up_(up)}` :
    h.kind === 'soft' && h.total <= 20 ? `${BASE}/soft/soft-${h.total}` :
    h.kind === 'pair' ? `${BASE}/pairs/pair-${pairWord(h.rank)}` : `${BASE}/hands`
};

async function get(url) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { redirect: 'follow', headers: { 'user-agent': 'html-games link checker' } });
      const body = await res.text();
      return { status: res.status, finalUrl: res.url, body };
    } catch (e) {
      if (attempt >= 2) return { status: 0, finalUrl: url, body: '', error: String(e.cause || e.message) };
      await sleep(1500 * (attempt + 1));
    }
  }
}

const text = s => s.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
function headings(body) {
  const title = (body.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '';
  const h1 = (body.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1] || '';
  return { title: text(title), h1: text(h1) };
}

// Does this heading name the hand and the dealer card? Accepts the common spellings.
function names(s, h, up) {
  const t = ' ' + s.toLowerCase().replace(/[^a-z0-9,-]+/g, ' ') + ' ';
  const upWords = up === null ? [] : up === 'A' ? ['a', 'ace', '11'] : up === '10' ? ['10', 't', 'ten'] : [up];
  const vs = up === null || upWords.some(u => new RegExp(`\\b(vs|v|versus|against)\\s+(dealer\\s+)?${u}(?![\\w-])`).test(t));   // "vs 2-7" is a range, not upcard 2
  let hand;
  if (h.kind === 'pair') {
    const r = h.rank === 'A' ? '(a|ace|aces)' : h.rank === '10' ? '(10|t|ten|tens)' : `${h.rank}s?`;
    hand = new RegExp(`\\b(pair\\s+of\\s+${r}|pairs?\\s+${r}|${r}\\s*,\\s*${r}|${r}\\s+${r})\\b`).test(t);
  } else hand = new RegExp(`\\b${h.kind}\\s+${h.total}\\b`).test(t);
  return hand && vs;
}

// A hand page must show the play against this upcard: its "vs dealer" table lists every upcard 2-10 and A.
function hasUpcardRow(body, up) {
  const t = text(body.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ''));
  const m = t.match(/vs dealer Dealer ((?:\S+ ){10})Play/i);
  return !!m && m[1].trim().split(' ').map(x => x.toUpperCase()).includes(up);
}

async function index() {
  const r = await get(`${BASE}/hands`);
  console.log(`GET ${BASE}/hands -> ${r.status} ${r.finalUrl}${r.error ? ' ' + r.error : ''}`);
  const links = [...new Set([...r.body.matchAll(/href="([^"]*\/hands\/[^"#?]+)"/g)].map(m => new URL(m[1], BASE).pathname))].sort();
  fs.writeFileSync(path.join(__dirname, 'hands-index.txt'), links.join('\n') + '\n');
  console.log(`${links.length} hand links (saved to scripts/hands-index.txt)`);
  console.log(links.join('\n'));
}

async function check() {
  let urlFor, source;
  let BJ = null, verified = null;
  if (args.includes('--game')) {
    const { loadGame } = require(path.join(ROOT, 'tests/helpers/load-game'));
    BJ = loadGame('blackjack', 'BJ');
    urlFor = (h, up) => BJ.getReasoningUrl(h.cards.map(r => ({ r, s: 0 })), { r: up, s: 0 });
    source = 'getReasoningUrl in blackjack/index.html';
    // The game must fall back exactly where the site check found no page for the cell, and nowhere else.
    verified = new Set(JSON.parse(fs.readFileSync(path.join(__dirname, 'link-results/site.json'), 'utf8'))
      .filter(r => r.result === 'PASS').map(r => `${r.key}|${r.up}`));
  } else {
    const p = opt('pattern', 'index');
    if (!PATTERNS[p]) throw new Error('unknown pattern ' + p);
    urlFor = PATTERNS[p]; source = `pattern "${p}"`;
  }
  const only = opt('only', null);   // e.g. --only soft
  const rows = [], cache = new Map();
  const hands = allHands().filter(h => !only || h.kind === only);
  const ups = opt('ups', null) ? opt('ups').split(',') : UPS;   // e.g. --ups 10,A
  console.log(`Checking ${hands.length * ups.length} combinations from ${source}`);
  for (const h0 of hands) for (const up of ups) {
    let h = h0, classified = '';
    if (BJ) {   // judge the page against the hand the game itself sees (hard 4 can only be dealt as 2,2, a pair)
      const k = BJ.handKey(h0.cards.map(r => ({ r, s: 0 })));
      if (k.key !== h0.key) { h = allHands().find(x => x.key === k.key); classified = `game plays ${h0.cards.join(',')} as ${handLabel(h)}`; }
    }
    const url = urlFor(h0, up);
    const fallback = url === `${BASE}/hands`;
    let r = cache.get(url);
    if (!r) { r = await get(url); cache.set(url, r); await sleep(DELAY); }
    const { title, h1 } = headings(r.body);
    const redirected = r.finalUrl.replace(/\/$/, '') !== url.replace(/\/$/, '');
    const handPage = !/-vs-/.test(url);   // one page for the hand, with a row for every upcard
    let match = null;
    if (fallback) match = /hand decisions/i.test(title + ' ' + h1) ? 'index' : null;
    else if (handPage) match = (names(title, h, null) || names(h1, h, null)) && hasUpcardRow(r.body, up) ? 'hand (all upcards)' : null;
    else if (names(title, h, up) || names(h1, h, up)) match = 'hand+upcard';
    let pass = r.status === 200 && !redirected && !!match, why = classified;
    if (verified && fallback === verified.has(`${h.key}|${up}`)) { pass = false; why = fallback ? 'falls back although a verified page exists' : 'links a page the site check did not verify'; }
    rows.push({ hand: handLabel(h0), key: h0.key, kind: h0.kind, up, url, why, status: r.status, finalUrl: r.finalUrl, bytes: r.body.length, title, h1,
      contentMatch: match || 'no', result: pass ? (fallback ? 'FALLBACK' : 'PASS') : 'FAIL', error: r.error });
    process.stdout.write(pass ? (fallback ? 'f' : '.') : 'x');
  }
  process.stdout.write('\n');
  const tag = opt('out', args.includes('--game') ? 'game' : 'pattern');
  fs.writeFileSync(path.join(__dirname, `link-results/${tag}.json`), JSON.stringify(rows, null, 1) + '\n');
  const md = ['| Hand | Upcard | URL | Status | Content match | Result |', '| --- | --- | --- | --- | --- | --- |',
    ...rows.map(r => `| ${r.hand} | ${r.up} | ${r.url} | ${r.status}${r.finalUrl !== r.url ? ' → ' + r.finalUrl : ''} | ${r.contentMatch} | ${r.result}${r.why ? ' (' + r.why + ')' : ''} |`)];
  fs.writeFileSync(path.join(__dirname, `link-results/${tag}.md`), md.join('\n') + '\n');
  const count = k => rows.filter(r => r.result === k).length;
  console.log(`PASS ${count('PASS')}  FALLBACK ${count('FALLBACK')}  FAIL ${count('FAIL')}  of ${rows.length}`);
  for (const kind of ['hard', 'soft', 'pair']) {
    const k = rows.filter(r => r.kind === kind);
    if (k.length) console.log(`  ${kind}: ${k.filter(r => r.result === 'PASS').length} pass, ${k.filter(r => r.result === 'FALLBACK').length} fallback, ${k.filter(r => r.result === 'FAIL').length} fail of ${k.length}`);
  }
  const fails = rows.filter(r => r.result === 'FAIL');
  for (const n of [...new Set(rows.filter(r => r.why && r.result !== 'FAIL').map(r => r.why))]) console.log('  note: ' + n);
  for (const f of fails.slice(0, 40)) console.log(`  FAIL ${f.hand} vs ${f.up}: ${f.why ? f.why + '; ' : ''}${f.status} ${f.finalUrl} title="${f.title.slice(0, 60)}" h1="${f.h1.slice(0, 60)}"${f.error ? ' ' + f.error : ''}`);
  if (fails.length > 40) console.log(`  ... ${fails.length - 40} more in scripts/link-results/${tag}.md`);
  process.exitCode = fails.length ? 1 : 0;
}

// Write the game's link map from the site check: only cells whose page passed. Everything else falls back to /hands.
function links() {
  const rows = JSON.parse(fs.readFileSync(path.join(__dirname, 'link-results/site.json'), 'utf8'));
  const bad = rows.filter(r => r.result === 'FAIL');
  if (bad.length) throw new Error(`site.json has ${bad.length} failures: fix the pattern before writing links`);
  const pages = {};
  for (const r of rows) if (r.result === 'PASS') pages[`${r.key}|${r.up}`] = r.url.slice(BASE.length);
  // What each page shows as its answer (scripts/compare-strategy.js), so the trainer can say when it differs.
  const answers = JSON.parse(fs.readFileSync(path.join(__dirname, 'link-results/page-answers.json'), 'utf8'));
  for (const cell of Object.keys(pages)) if (!answers[cell]) throw new Error(`no page answer for ${cell}: run scripts/compare-strategy.js`);
  const out = { about: 'Generated by node scripts/verify-links.js links from scripts/link-results/site.json (verified pages) and page-answers.json (each page\'s answer: the headline code, for 6 decks S17 DAS, and its By-the-rules codes). Cells not listed link to the fallback. Do not edit by hand.',
    checked: fs.statSync(path.join(__dirname, 'link-results/site.json')).mtime.toISOString().slice(0, 10),
    base: BASE, fallback: '/hands', pages,
    answers: Object.fromEntries(Object.keys(pages).map(c => [c, answers[c]])) };
  fs.writeFileSync(path.join(ROOT, 'blackjack/src/links.json'), JSON.stringify(out, null, 1) + '\n');
  console.log(`wrote blackjack/src/links.json: ${Object.keys(pages).length} verified cells, ${rows.length - Object.keys(pages).length} fall back to ${BASE}/hands`);
}

module.exports = { allHands, names, PATTERNS };
if (require.main === module) {
  const cmd = args[0];
  (cmd === 'index' ? index() : cmd === 'check' ? check() : cmd === 'links' ? Promise.resolve().then(links) : Promise.reject(new Error('usage: verify-links.js index|check|links'))).catch(e => { console.error(e); process.exit(2); });
}
