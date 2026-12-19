#!/usr/bin/env node
// Compare the trainer's recommendations with bjtheorem.com, cell by cell (needs the network):
//
//   1. Charts: the game's chart (through its own resolve()) against bjtheorem.com's full chart pages for
//      4-8 decks, DAS, with S17/H17 and with and without late surrender. Two checks per cell: the play on
//      the first two cards, and the play when doubling is not allowed (Dh vs Ds, i.e. three or more cards).
//   2. Linked pages: for every hand page the game links to, what the page shows as its answer (the title for
//      hard hands, the per-upcard row for soft hands and pairs) and, where it has one, its "By the rules"
//      table, against the game's play under each table setting. This lists where a player who follows the
//      link will read a different play from the one the trainer gave.
//
// Usage: NODE_USE_ENV_PROXY=1 node scripts/compare-strategy.js
//   -> scripts/link-results/strategy-compare.json (the report)
//   -> scripts/link-results/page-answers.json (each linked cell's codes as the page shows them; the
//      `links` step of verify-links.js embeds these so the trainer can say when a page's answer differs)
// Exits 1 when the charts differ (today: 5 surrender-vs-ace cells with late surrender on, where bjtheorem.com
// does not surrender and the trainer follows the standard published chart).
const fs = require('fs');
const path = require('path');
const { loadGame, gameScript } = require('../tests/helpers/load-game');
const { allHands } = require('./verify-links');

const BASE = 'https://bjtheorem.com';
const UPS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'A'];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const BJ = loadGame('blackjack', 'BJ');
BJ.Strategy.load(gameScript('blackjack').html.match(/<script type="application\/json" id="strategy">([\s\S]*?)<\/script>/)[1]);
const links = JSON.parse(fs.readFileSync(path.join(__dirname, '../blackjack/src/links.json'), 'utf8'));
const card = r => ({ r, s: 0 });
const text = b => b.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');
async function get(p) { const r = await fetch(BASE + p); const b = await r.text(); await sleep(400); if (r.status !== 200) throw new Error(`${p}: ${r.status}`); return b; }

// The game's play for a hand. Two-card hands for the first decision; for "no double", a hand that can't
// double (the game's availability rules) - we pass balance 0 so double and split are unavailable only for
// double: split needs balance too, so for pairs the no-double check is skipped.
const CONFIGS = [
  { name: 'S17', chart: 'S17', surrender: false, page: '/strategy/6-deck-s17-das' },
  { name: 'H17', chart: 'H17', surrender: false, page: '/strategy/6-deck-h17-das' },
  { name: 'S17+LS', chart: 'S17', surrender: true, page: '/strategy/6-deck-s17-das-surrender' },
  { name: 'H17+LS', chart: 'H17', surrender: true, page: '/strategy/6-deck-h17-das-surrender' }
];
function gamePlay(cards, up, cfg, noDouble) {
  const ctx = { chart: cfg.chart, surrender: cfg.surrender, fromSplit: false, splitAces: false, handCount: 1, balance: noDouble ? 0 : 1e9, bet: 1000 };
  return BJ.resolve(cards.map(card), card(up), ctx).action;
}
// bjtheorem.com codes -> action, on the first two cards or when doubling isn't allowed. DAS is on throughout.
function sitePlay(code, noDouble, surrender) {
  const c = code.toUpperCase();
  if (c === 'H') return 'hit';
  if (c === 'S') return 'stand';
  if (c === 'P' || c === 'PH' || c === 'PS') return 'split';
  if (c === 'D' || c === 'DH') return noDouble ? 'hit' : 'double';
  if (c === 'DS') return noDouble ? 'stand' : 'double';
  if (c[0] === 'R') {   // R, Rh, Rs, Rp: surrender if allowed, else the second letter
    if (surrender && !noDouble) return 'surrender';
    return { RS: 'stand', RP: 'split', RH: 'hit', R: 'hit' }[c] || 'hit';
  }
  throw new Error('unknown site code ' + code);
}
// Representative cards for a chart row. Hard rows use two different non-ace cards (three where needed).
function cardsFor(table, row) {
  if (table === 'pairs') { const r = row.split(',')[0]; return [r, r]; }
  if (table === 'soft') return ['A', String(+row - 11)];
  const t = +row;
  if (t <= 11) return ['2', String(t - 2)];
  if (t <= 19) return ['10', String(t - 10)];
  return ['10', '5', String(t - 15)];
}

function parseChart(body) {
  const t = text(body), out = {};
  for (const [label, table] of [['Hard totals Hard', 'hard'], ['Soft hands Soft', 'soft'], ['Pairs Pair', 'pairs']]) {
    const i = t.indexOf(label);
    if (i < 0) throw new Error('chart section missing: ' + label);
    const words = t.slice(i + label.length).trim().split(' ');
    if (words.slice(0, 10).join(' ') !== UPS.join(' ')) throw new Error('unexpected header in ' + label);
    let k = 10;
    out[table] = {};
    while (k + 10 < words.length && /^(\d+|A,A|\d+,\d+)$/.test(words[k])) { out[table][words[k]] = words.slice(k + 1, k + 11); k += 11; }
  }
  return out;
}

(async () => {
  const report = { charts: {}, pages: [] };
  const diffs = [];
  // 1. Charts
  for (const cfg of CONFIGS) {
    const site = parseChart(await get(cfg.page));
    let cells = 0;
    for (const table of ['hard', 'soft', 'pairs']) for (const [row, codes] of Object.entries(site[table])) {
      const cards = cardsFor(table, row);
      UPS.forEach((up, col) => {
        for (const noDouble of table === 'pairs' ? [false] : [false, true]) {
          const hand = noDouble ? threeCards(cards) : cards;   // three cards: no double, no surrender
          if (!hand) continue;                                 // e.g. hard 5 can't be made with three cards
          const want = sitePlay(codes[col], noDouble, cfg.surrender);
          const got = gamePlay(hand, up, cfg, false);
          cells++;
          if (got !== want) diffs.push({ config: cfg.name, table, row, up, situation: noDouble ? 'cannot double' : 'first decision', game: got, bjtheorem: want, code: codes[col] });
        }
      });
    }
    report.charts[cfg.name] = { page: cfg.page, cells };
    console.log(`${cfg.name.padEnd(7)} ${cfg.page}: ${cells} checks`);
  }
  report.chartDifferences = diffs;
  console.log(diffs.length ? `chart differences: ${diffs.length}\n  ` + diffs.map(d => `${d.config} ${d.table} ${d.row} vs ${d.up} (${d.situation}): game ${d.game}, bjtheorem ${d.bjtheorem} [${d.code}]`).join('\n  ') : 'charts: the game agrees with bjtheorem.com on every cell, in all four rule sets');

  // 2. Linked pages
  const pages = [...new Set(Object.values(links.pages))];
  const pageInfo = {};
  for (const p of pages) {
    const b = await get(p), t = text(b);
    const info = { headline: {}, byRules: {} };
    if (p.includes('-vs-')) {
      const m = (b.match(/<title>([^<]*)/) || [])[1].match(/:\s*(\w+)/);
      info.headlineAll = m ? m[1].toLowerCase() : null;
      for (const r of t.matchAll(/(\d)-Deck · (S17|H17) · DAS( · Surrender)? (\w+) /g)) info.byRules[`${r[1]}D ${r[2]}${r[3] ? '+LS' : ''}`] = r[4];
      // The headline is the 6-deck S17 DAS play; keep its code, and check the title says the same.
      info.headlineCode = info.byRules['6D S17'];
      if (!info.headlineCode || sitePlay(info.headlineCode, false, false) !== info.headlineAll) throw new Error(`${p}: title says ${info.headlineAll}, rules table S17 row says ${info.headlineCode}`);
    } else {
      const m = t.match(/vs dealer Dealer (?:\S+ ){10}Play ((?:\S+ ){10})/i);
      if (!m) throw new Error('no play row on ' + p);
      m[1].trim().split(' ').forEach((code, i) => { info.headline[UPS[i]] = code; });
    }
    pageInfo[p] = info;
  }
  const mismatch = [];
  for (const h of allHands()) for (const up of UPS) {
    const cards = h.cards, k = BJ.handKey(cards.map(card)).key, p = links.pages[`${k}|${up}`];
    if (!p) continue;
    const info = pageInfo[p];
    for (const cfg of CONFIGS) {
      const ctx = { chart: cfg.chart, surrender: cfg.surrender, fromSplit: false, splitAces: false, handCount: 1, balance: 1e9, bet: 1000 };
      const game = BJ.resolve(cards.map(card), card(up), ctx).action;
      const headline = info.headlineAll || sitePlay(info.headline[up], cards.length > 2, false);
      const rulesKey = `6D ${cfg.name}`, ruled = info.byRules[rulesKey];
      const row = { cell: `${k} vs ${up}`, page: p, config: cfg.name, game, headline, rulesTable: ruled ? sitePlay(ruled, cards.length > 2, cfg.surrender) : null };
      if (row.headline !== game) mismatch.push(row);
    }
  }
  report.headlineDifferences = mismatch;
  // Per linked cell: the code the page shows as its answer, and its rules-table codes for the 6-deck rows.
  const answers = {};
  for (const [cell, p] of Object.entries(links.pages)) {
    const info = pageInfo[p], up = cell.split('|')[1];
    const rules = {};
    for (const [k, v] of Object.entries(info.byRules)) if (k.startsWith('6D ')) rules[k.slice(3)] = v;
    answers[cell] = info.headlineCode ? { headline: info.headlineCode, rules } : { headline: info.headline[up], rules: {} };
  }
  fs.writeFileSync(path.join(__dirname, 'link-results/page-answers.json'), JSON.stringify(answers, null, 1) + '\n');
  for (const cfg of CONFIGS) {
    const m = mismatch.filter(r => r.config === cfg.name);
    console.log(`\nlinked page answer differs from the game, ${cfg.name}: ${m.length} cells`);
    for (const r of m) console.log(`  ${r.cell.padEnd(14)} game ${r.game.padEnd(9)} page headline ${r.headline.padEnd(9)} rules table: ${r.rulesTable === null ? 'none for these rules' : r.rulesTable === r.game ? 'agrees with the game' : 'says ' + r.rulesTable}`);
  }
  fs.writeFileSync(path.join(__dirname, 'link-results/strategy-compare.json'), JSON.stringify(report, null, 1) + '\n');
  process.exitCode = diffs.length ? 1 : 0;
})().catch(e => { console.error(e); process.exit(2); });

// A three-card hand with the same total and softness (it can't double or surrender), or null.
function threeCards(cards) {
  const want = BJ.Hand.info(cards.map(card)), R = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10'];
  for (const a of R) for (const b of R) for (const c of R) {
    const i = BJ.Hand.info([a, b, c].map(card));
    if (i.total === want.total && i.soft === want.soft) return [a, b, c];
  }
  return null;
}
