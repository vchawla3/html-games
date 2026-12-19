#!/usr/bin/env node
// Check the trainer's explanations through its own getStrategyNote() and getReasoningUrl() (loaded from
// blackjack/index.html, not a copy of the logic):
//   1. Every cell the game can produce (hard 4-21, soft 13-21, pairs 2,2 to A,A, each against 2-10 and A),
//      on both charts, gets a note whose action is the action the trainer recommends for that cell.
//   2. Every two- and three-card hand, in every context (split, hand limit, low balance), on both charts,
//      gets a note for the recommended action, including fallbacks such as "surrender, else hit".
//   3. Every cell links to its verified bjtheorem.com page, or to the /hands fallback where the link check
//      found none (scripts/link-results/site.json).
//
// Usage: node scripts/check-notes.js [--list]   (--list prints the note and link for every cell)
const fs = require('fs');
const path = require('path');
const { loadGame, gameScript } = require('../tests/helpers/load-game');
const { allHands } = require('./verify-links');

const BJ = loadGame('blackjack', 'BJ');
BJ.Strategy.load(gameScript('blackjack').html.match(/<script type="application\/json" id="strategy">([\s\S]*?)<\/script>/)[1]);
const UPS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'A'];
const card = r => ({ r, s: 0 });
const FIRST = { fromSplit: false, splitAces: false, handCount: 1, balance: 1e9, bet: 1000 };
const problems = [], listing = [], used = new Set();

// 0. Reasons, not just actions. A note that names a dealer rule must be limited to that rule, and a note
//    that says doubling isn't available must be limited to hands that can't double (notes.json conditions).
for (const n of BJ.Notes.list) {
  if (/stands on soft 17/i.test(n.text) && n.chart !== 'S17') problems.push(`note ${n.id} talks about a dealer who stands on soft 17 but isn't limited to S17`);
  if (/hits soft 17/i.test(n.text) && n.chart !== 'H17') problems.push(`note ${n.id} talks about a dealer who hits soft 17 but isn't limited to H17`);
  if (/isn't available|not available/i.test(n.text) && n.canDouble !== false) problems.push(`note ${n.id} says doubling isn't available but isn't limited to hands that can't double`);
}
// The note shown for one decision: its conditions hold, and it doesn't suggest doubling where doubling is allowed and wrong.
function reasonProblem(n, ctx) {
  if (n.chart && n.chart !== ctx.chart) return `note ${n.id} is for ${n.chart}, shown on ${ctx.chart}`;
  if (n.canDouble !== null && n.canDouble !== n.when.canDouble) return `note ${n.id} assumes doubling is ${n.canDouble ? '' : 'not '}allowed, but it is${n.when.canDouble ? '' : 'n\'t'}`;
  if (n.when.canDouble && n.action !== 'double' && /double instead/i.test(n.text)) return `note ${n.id} suggests doubling where doubling is allowed but not the play`;
  return '';
}

// 1. The cells. Hard 4 is only ever dealt as 2,2, so it is reached as a pair that can't be split.
const siteRows = JSON.parse(fs.readFileSync(path.join(__dirname, 'link-results/site.json'), 'utf8'));
const verified = new Map(siteRows.filter(r => r.result === 'PASS').map(r => [`${r.key}|${r.up}`, r.url]));
let cells = 0, exact = 0, perHand = 0, fallback = 0;
for (const chart of ['S17', 'H17']) {
  for (const h of allHands()) {
    const cards = h.cards.map(card);
    const ctx = { ...FIRST, chart, ...(h.key === 'hard-4' ? { fromSplit: true, handCount: 4 } : {}) };
    for (const up of UPS) {
      cells++;
      const r = BJ.resolve(cards, card(up), ctx), n = BJ.getStrategyNote(cards, card(up), ctx);
      const where = `${chart} ${h.key} vs ${up}`;
      if (!n) { problems.push(`${where}: no note for ${r.action}`); continue; }
      if (n.action !== r.action) problems.push(`${where}: note ${n.id} is for ${n.action}, trainer recommends ${r.action}`);
      const rp = reasonProblem(n, ctx); if (rp) problems.push(`${where}: ${rp}`);
      used.add(n.id);
      if (chart === 'S17') {
        const url = BJ.getReasoningUrl(cards, card(up)), want = verified.get(`${h.key}|${up}`);
        const k = BJ.handKey(cards).key;   // the hand as the game sees it (hard 4 is the pair 2,2)
        const wantGame = verified.get(`${k}|${up}`) || 'https://bjtheorem.com/hands';
        if (url !== wantGame) problems.push(`${h.key} vs ${up}: links ${url}, verified page is ${wantGame}`);
        if (url.endsWith('/hands')) fallback++; else if (url.includes('-vs-')) exact++; else perHand++;
        listing.push(`${h.key}\t${up}\t${r.label}\t${r.action}\t${n.id}\t${url}${want || k === h.key ? '' : '  (as ' + k + ')'}`);
      }
    }
  }
}

// 2. Every reachable hand in every context.
const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10'];
const ctxs = [{}, { surrender: false }, { fromSplit: true, handCount: 2 }, { fromSplit: true, handCount: 4 }, { balance: 0 }, { fromSplit: true, handCount: 3, balance: 0 }];
const hands = [];
for (let a = 0; a < 10; a++) for (let b = a; b < 10; b++) { hands.push([ranks[a], ranks[b]]); for (let c = b; c < 10; c++) hands.push([ranks[a], ranks[b], ranks[c]]); }
let lookups = 0;
for (const chart of ['S17', 'H17']) for (const h of hands) {
  const cards = h.map(card);
  if (BJ.Hand.info(cards).total >= 21) continue;
  for (const up of UPS) for (const c of ctxs) {
    const ctx = { ...FIRST, ...c, chart };
    const r = BJ.resolve(cards, card(up), ctx), n = BJ.getStrategyNote(cards, card(up), ctx);
    lookups++;
    if (!n || n.action !== r.action) problems.push(`${chart} ${h.join(',')} vs ${up} ${JSON.stringify(c)}: ${n ? 'note ' + n.id + ' is for ' + n.action : 'no note'}, trainer recommends ${r.action}`);
    else { const rp = reasonProblem(n, ctx); if (rp) problems.push(`${chart} ${h.join(',')} vs ${up} ${JSON.stringify(c)}: ${rp}`); used.add(n.id); }
  }
}

// 4. Caveats: on the first decision, the panel says the page leads with a different play exactly where
//    scripts/compare-strategy.js found the page's answer differs from the game, for each table setting.
const compare = JSON.parse(fs.readFileSync(path.join(__dirname, 'link-results/strategy-compare.json'), 'utf8'));
const CONFIGS = { 'S17': ['S17', false], 'H17': ['H17', false], 'S17+LS': ['S17', true], 'H17+LS': ['H17', true] };
const caveatCounts = {};
for (const [name, [chart, surrender]] of Object.entries(CONFIGS)) {
  const want = new Set(compare.headlineDifferences.filter(d => d.config === name).map(d => d.cell));
  const got = new Set();
  for (const h of allHands()) for (const up of UPS) {
    const cards = h.cards.map(card), ctx = { ...FIRST, chart, surrender };
    if (BJ.explain(cards, card(up), ctx).caveat) got.add(`${BJ.handKey(cards).key} vs ${up}`);
  }
  caveatCounts[name] = got.size;
  for (const c of want) if (!got.has(c)) problems.push(`${name} ${c}: the page's answer differs but the panel doesn't say so`);
  for (const c of got) if (!want.has(c)) problems.push(`${name} ${c}: the panel says the page differs, but it doesn't`);
}

const unused = BJ.Notes.list.map(n => n.id).filter(id => !used.has(id));
if (process.argv.includes('--list')) console.log(['cell\tup\tlabel\taction\tnote\tlink', ...listing].join('\n'));
console.log(`cells: ${cells} (${cells / 2} per chart, S17 and H17), each with a note matching the recommended action`);
console.log(`links: ${exact} exact hand+upcard pages, ${perHand} one-per-hand pages, ${fallback} fall back to /hands`);
console.log(`page-answer caveats (first decision): ${Object.entries(caveatCounts).map(([k, v]) => k + ' ' + v).join(', ')}, matching scripts/compare-strategy.js`);
console.log(`every 2- and 3-card hand in ${ctxs.length} contexts: ${lookups} lookups`);
if (unused.length) problems.push('notes never used: ' + unused.join(', '));
if (problems.length) { console.log(`FAIL: ${problems.length} problems\n  ` + problems.slice(0, 40).join('\n  ')); process.exit(1); }
console.log(`PASS: ${BJ.Notes.list.length} notes, all used; every note matches the recommended action, its rule and doubling conditions hold, and every link matches the link check`);
