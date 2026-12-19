#!/usr/bin/env node
// Verify bjtheorem.com hand links for every hand the blackjack trainer can produce.
//
//   node scripts/verify-links.js index                 # list every hand link on https://bjtheorem.com/hands
//   node scripts/verify-links.js check [--pattern P]   # request every URL and check the page is that hand
//   node scripts/verify-links.js check --game          # use getReasoningUrl from blackjack/index.html itself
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
  if (args.includes('--game')) {
    const { loadGame } = require(path.join(ROOT, 'tests/helpers/load-game'));
    const BJ = loadGame('blackjack', 'BJ');
    urlFor = (h, up) => BJ.getReasoningUrl(h.cards.map(r => ({ r, s: 0 })), { r: up, s: 0 });
    source = 'getReasoningUrl in blackjack/index.html';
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
  for (const h of hands) for (const up of ups) {
    const url = urlFor(h, up);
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
    const pass = r.status === 200 && !redirected && !!match;
    rows.push({ hand: handLabel(h), kind: h.kind, up, url, status: r.status, finalUrl: r.finalUrl, bytes: r.body.length, title, h1,
      contentMatch: match || 'no', result: pass ? (fallback ? 'FALLBACK' : 'PASS') : 'FAIL', error: r.error });
    process.stdout.write(pass ? (fallback ? 'f' : '.') : 'x');
  }
  process.stdout.write('\n');
  const tag = opt('out', args.includes('--game') ? 'game' : 'pattern');
  fs.writeFileSync(path.join(__dirname, `link-results/${tag}.json`), JSON.stringify(rows, null, 1) + '\n');
  const md = ['| Hand | Upcard | URL | Status | Content match | Result |', '| --- | --- | --- | --- | --- | --- |',
    ...rows.map(r => `| ${r.hand} | ${r.up} | ${r.url} | ${r.status}${r.finalUrl !== r.url ? ' → ' + r.finalUrl : ''} | ${r.contentMatch} | ${r.result} |`)];
  fs.writeFileSync(path.join(__dirname, `link-results/${tag}.md`), md.join('\n') + '\n');
  const count = k => rows.filter(r => r.result === k).length;
  console.log(`PASS ${count('PASS')}  FALLBACK ${count('FALLBACK')}  FAIL ${count('FAIL')}  of ${rows.length}`);
  for (const kind of ['hard', 'soft', 'pair']) {
    const k = rows.filter(r => r.kind === kind);
    if (k.length) console.log(`  ${kind}: ${k.filter(r => r.result === 'PASS').length} pass, ${k.filter(r => r.result === 'FALLBACK').length} fallback, ${k.filter(r => r.result === 'FAIL').length} fail of ${k.length}`);
  }
  const fails = rows.filter(r => r.result === 'FAIL');
  for (const f of fails.slice(0, 40)) console.log(`  FAIL ${f.hand} vs ${f.up}: ${f.status} ${f.finalUrl} title="${f.title.slice(0, 60)}" h1="${f.h1.slice(0, 60)}"${f.error ? ' ' + f.error : ''}`);
  if (fails.length > 40) console.log(`  ... ${fails.length - 40} more in scripts/link-results/${tag}.md`);
  process.exitCode = fails.length ? 1 : 0;
}

module.exports = { allHands, names, PATTERNS };
if (require.main === module) {
  const cmd = args[0];
  (cmd === 'index' ? index() : cmd === 'check' ? check() : Promise.reject(new Error('usage: verify-links.js index|check'))).catch(e => { console.error(e); process.exit(2); });
}
