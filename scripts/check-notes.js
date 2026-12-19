#!/usr/bin/env node
// Check that every strategy cell gets an explanation note whose action matches the chart.
// For each chart (S17, H17), hand type, row and dealer upcard this follows the code's fallback chain
// (e.g. surrender -> hit, double -> stand, split -> play as a hard total) and requires a note for every
// action the trainer could recommend there, keyed by that action.
//
// Usage: node scripts/check-notes.js [--list]   (--list prints the note chosen for every cell)
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const strategy = JSON.parse(fs.readFileSync(path.join(ROOT, 'blackjack/src/strategy.json'), 'utf8'));
const { notes } = JSON.parse(fs.readFileSync(path.join(ROOT, 'design/strategy-notes.json'), 'utf8'));
const UPS = strategy.upcards;                       // ["2".."10","A"]
const PAIR_ROWS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10'];

// "4-8", "2,7-A", "15,16" -> list of keys, in the order of `order`.
function expand(spec, order) {
  const out = new Set();
  for (const part of String(spec).split(',')) {
    const [a, b] = part.split('-');
    if (b === undefined) { out.add(a); continue; }
    const i = order.indexOf(a), j = order.indexOf(b);
    if (i < 0 || j < 0 || j < i) throw new Error(`bad range ${part}`);
    for (let k = i; k <= j; k++) out.add(order[k]);
  }
  for (const k of out) if (!order.includes(k)) throw new Error(`bad key ${k} in ${spec}`);
  return out;
}
const span = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => String(a + i));
const ROW_ORDER = { hard: span(4, 21), soft: span(12, 21), pairs: PAIR_ROWS };
const compiled = notes.map(n => ({ ...n, rowSet: expand(n.rows, ROW_ORDER[n.table]), upSet: expand(n.ups, UPS) }));

function find(table, row, up, action) {
  return compiled.find(n => n.table === table && n.action === action && n.rowSet.has(row) && n.upSet.has(up)) || null;
}
// A pair whose recommended action has no pair note is explained as its total (A,A as soft 12),
// e.g. 5,5 that can't be doubled is explained as hard 10.
function noteFor(table, row, up, action) {
  return find(table, row, up, action) ||
    (table === 'pairs' ? (row === 'A' ? find('soft', '12', up, action) : find('hard', String(2 * +row), up, action)) : null);
}

// Every (table, row, action) the trainer can recommend for one cell, primary first.
function chain(chart, table, row, col) {
  const out = [];
  let code = strategy.strategies[chart][table][row][col], t = table, r = row;
  for (let hops = 0; hops < 5 && code; hops++) {
    const def = strategy.codes[code];
    out.push({ table: t, row: r, action: def.action, code, primary: hops === 0 });
    if (!def.fallback) break;
    if (def.fallback === 'lookupAsHard') {
      // A pair that can't be split is played as its total: A,A as soft 12, others as hard.
      [t, r] = row === 'A' ? ['soft', '12'] : ['hard', String(2 * +row)];
      code = strategy.strategies[chart][t][r][col];
    } else code = def.fallback;
  }
  // Every action falls through to "stand" if nothing else is available (e.g. hard 21).
  return out;
}

const problems = [], used = new Set(), listing = [];
let cells = 0, lookups = 0;
for (const chart of ['S17', 'H17']) {
  for (const table of ['hard', 'soft', 'pairs']) {
    for (const row of ROW_ORDER[table]) {
      UPS.forEach((up, col) => {
        cells++;
        for (const step of chain(chart, table, row, col)) {
          lookups++;
          const n = noteFor(step.table, step.row, up, step.action);
          if (!n) { problems.push(`${chart} ${table} ${row} vs ${up}: no note for ${step.action} (${step.table} ${step.row}, code ${step.code})`); continue; }
          if (n.action !== step.action) problems.push(`${chart} ${table} ${row} vs ${up}: note ${n.id} is for ${n.action}, chart says ${step.action}`);
          used.add(n.id);
          if (step.primary) listing.push(`${chart}\t${table}\t${row}\t${up}\t${step.code}\t${n.id}`);
        }
      });
    }
  }
}
const unused = compiled.filter(n => !used.has(n.id)).map(n => n.id);
const dupIds = compiled.map(n => n.id).filter((id, i, a) => a.indexOf(id) !== i);

if (process.argv.includes('--list')) console.log(['chart\ttable\trow\tup\tcode\tnote', ...listing].join('\n'));
console.log(`${notes.length} notes; ${cells} chart cells (2 charts); ${lookups} recommendation lookups including fallbacks`);
if (unused.length) console.log('unused notes: ' + unused.join(', '));
if (dupIds.length) problems.push('duplicate note ids: ' + dupIds.join(', '));
if (problems.length) { console.log(`FAIL: ${problems.length} problems\n  ` + problems.join('\n  ')); process.exit(1); }
console.log('PASS: every cell and every fallback action has a note whose action matches the chart');
