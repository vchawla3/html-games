// Blackjack: exact payouts for every kind of round with a stacked shoe, plus grading. The long random
// simulation lives in sim.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadGame, gameScript } = require('../../tests/helpers/load-game');

const BJ = loadGame('blackjack', 'BJ');
const json = gameScript('blackjack').html.match(/<script type="application\/json" id="strategy">([\s\S]*?)<\/script>/)[1];
BJ.Strategy.load(json);
const S = BJ.S;

let queue = [];
BJ.Shoe.draw = () => { if (!queue.length) throw new Error('stacked shoe ran out'); return { r: queue.shift(), s: 0 }; };

function reset(h17 = false, surrender = false) {
  Object.assign(S.settings, { h17, surrender, insurance: true, pauseMistakes: false, vibrate: false, min: 1000, start: 100000, decks: 6 });
  S.balance = 100000; S.phase = 'bet'; S.busy = false; S.hands = []; S.bet = 0; S.lastBet = 0;
  S.session = JSON.parse(JSON.stringify(S.lifetime)); for (const k of ['graded', 'optimal', 'rounds', 'net', 'streak', 'hints']) S.session[k] = 0;
  BJ.applyLive();
}
// Deal order is player, dealer up, player, dealer hole; then any hits in order.
async function round(cards, moves, { insurance } = {}) {
  queue = cards.split(' ');
  S.bet = 0; BJ.addChip(1000);
  const start = S.balance;
  await BJ.deal();
  if (S.phase === 'insurance') await BJ.answerInsurance(!!insurance);
  for (const m of moves) { assert.equal(S.phase, 'player', `expected a decision before ${m}`); await BJ.act(m); }
  assert.equal(S.phase, 'bet', 'round finished');
  assert.equal(queue.length, 0, 'every stacked card was used');
  return { net: S.balance - start, tags: S.hands.map(h => h.tag) };
}

test('self-test passes', () => {
  for (const r of BJ.selfTest().rows) assert.ok(r.ok, `${r.hand} vs ${r.up} (${r.note}): ${r.got.join('/')}`);
});

test('blackjack pays 3:2', async () => {
  reset();
  const r = await round('A 9 K 7', []);
  assert.deepEqual(r, { net: 1500, tags: ['Blackjack'] });
});

test('dealer blackjack: insurance pays 2:1, even money is never graded optimal', async () => {
  reset();
  let r = await round('10 A 10 K', [], { insurance: true });
  assert.equal(r.net, 0, 'lose the bet, win 2:1 on half the bet');
  assert.equal(S.session.graded, 1); assert.equal(S.session.optimal, 0);
  r = await round('10 A 10 K', [], { insurance: false });
  assert.equal(r.net, -1000);
  assert.equal(S.session.optimal, 1);
  r = await round('A A K 7', [], { insurance: false });
  assert.deepEqual(r, { net: 1500, tags: ['Blackjack'] }, 'declined even money, dealer has no blackjack');
});

test('double, surrender, push', async () => {
  reset(false, true);
  let r = await round('6 6 5 10 10 10', ['double']);
  assert.deepEqual(r, { net: 2000, tags: ['Win'] });
  assert.equal(S.banner.kind, 'ok');
  r = await round('10 10 6 7', ['surrender']);
  assert.deepEqual(r, { net: -500, tags: ['Surrender'] });
  r = await round('10 10 9 9', ['stand']);
  assert.deepEqual(r, { net: 0, tags: ['Push'] });
});

test('splits: two hands, aces get one card and 21 is not a blackjack', async () => {
  reset();
  let r = await round('8 6 8 10 10 9 10', ['split', 'stand', 'stand']);
  assert.deepEqual(r, { net: 2000, tags: ['Win', 'Win'] }, 'dealer 16 draws a 10 and busts');
  r = await round('A 9 A 7 K 5 2', ['split']);
  assert.deepEqual(r, { net: 0, tags: ['Win', 'Lose'] });
  assert.ok(S.hands.every(h => h.cards.length === 2));
});

test('dealer soft 17: stands under S17, hits under H17', async () => {
  reset(false);
  let r = await round('10 A 8 6', ['stand'], { insurance: false });
  assert.deepEqual(r, { net: 1000, tags: ['Win'] });
  reset(true);
  r = await round('10 A 8 6 2', ['stand'], { insurance: false });
  assert.deepEqual(r, { net: -1000, tags: ['Lose'] });
});

test('a wrong move is graded and logged, a hinted one is not', async () => {
  reset();
  const g = S.session.graded, log = S.log.length;
  await round('10 6 6 10 10', ['hit']);           // 16 vs 6: stand is optimal; dealer 16 busts
  assert.equal(S.session.graded, g + 1);
  assert.equal(S.banner.kind, 'bad');
  assert.equal(S.log.length, log + 1);
  queue = '10 6 6 10 10'.split(' ');
  S.bet = 0; BJ.addChip(1000);
  await BJ.deal();
  BJ.showHint();
  assert.equal(S.hint.action, 'stand');
  await BJ.act('stand');
  assert.equal(S.session.graded, g + 1, 'hinted decision is not graded');
});

/* ---------- explanations: a note and a bjtheorem.com link after every decision ---------- */
const BJT = 'https://bjtheorem.com';
const why = () => ({ note: S.banner.why.noteId, url: S.banner.why.link && S.banner.why.link.url, kind: S.banner.kind });
async function start(cards) { queue = cards.split(' '); S.bet = 0; BJ.addChip(1000); await BJ.deal(); }
function finished() { assert.equal(S.phase, 'bet', 'round finished'); assert.equal(queue.length, 0, 'every stacked card was used'); }

test('explanations: every cell has a note for the recommended action and a verified link or the fallback', () => {
  const r = require('child_process').spawnSync(process.execPath, [require('path').join(__dirname, '../../scripts/check-notes.js')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /cells: 740 /);
});

test('explanations: getReasoningUrl and getStrategyNote by hand type', () => {
  reset();
  const c = s => s.split(',').map(r => ({ r, s: 0 })), u = r => ({ r, s: 0 });
  assert.equal(BJ.getReasoningUrl(c('8,5'), u('3')), `${BJT}/hands/hard-13-vs-3`);
  assert.equal(BJ.getReasoningUrl(c('10,6'), u('A')), `${BJT}/hands/hard-16-vs-a`);
  assert.equal(BJ.getReasoningUrl(c('Q,6'), u('K')), `${BJT}/hands/hard-16-vs-10`, 'faces count as 10');
  assert.equal(BJ.getReasoningUrl(c('A,7'), u('9')), `${BJT}/soft/soft-18`);
  assert.equal(BJ.getReasoningUrl(c('K,Q'), u('6')), `${BJT}/pairs/pair-10s`, 'any two ten-value cards are a pair');
  assert.equal(BJ.getReasoningUrl(c('A,A'), u('A')), `${BJT}/pairs/pair-aces`);
  assert.equal(BJ.getReasoningUrl(c('10,7'), u('7')), `${BJT}/hands`, 'hard 17 has no page');
  assert.equal(BJ.getReasoningUrl(c('3,4'), u('7')), `${BJT}/hands`, 'hard 7 has no page');
  assert.equal(BJ.getReasoningUrl(c('A,4,6'), u('5')), `${BJT}/hands`, 'soft 21 has no page');
  assert.equal(BJ.getReasoningLink(c('A,7'), u('9')).scope, 'hand');
  assert.equal(BJ.getReasoningLink(c('8,5'), u('3')).scope, 'exact');
  // Notes follow the chart and the context.
  assert.equal(BJ.getStrategyNote(c('6,5'), u('A'), { chart: 'S17' }).id, 'hard-11-hit-vs-a');
  assert.equal(BJ.getStrategyNote(c('6,5'), u('A'), { chart: 'H17' }).id, 'hard-11-double');
  assert.equal(BJ.getStrategyNote(c('3,4,4'), u('5')).id, 'hard-9-11-hit', 'three cards cannot double');
  assert.equal(BJ.getStrategyNote(c('10,6'), u('10')).id, 'hard-stiff-hit', 'surrender is off by default');
  assert.equal(BJ.getStrategyNote(c('10,6'), u('10'), { surrender: true }).id, 'hard-stiff-surrender');
  assert.equal(BJ.getStrategyNote(c('10,2,4'), u('10')).id, 'hard-stiff-hit', 'surrender only as the first decision');
  assert.equal(BJ.getStrategyNote(c('10,2'), u('3')).id, 'hard-12-vs-2-3');
  assert.equal(BJ.getStrategyNote(c('A,7'), u('A')).id, 'soft-18-hit');
  assert.equal(BJ.getStrategyNote(c('9,9'), u('7')).id, 'pair-9-vs-7');
  assert.equal(BJ.getStrategyNote(c('8,8'), u('A'), { chart: 'H17', surrender: true }).id, 'pair-8-surrender-vs-a');
  assert.equal(BJ.getStrategyNote(c('8,8'), u('A'), { chart: 'H17', surrender: true, fromSplit: true, handCount: 2 }).id, 'pair-8-split');
  assert.equal(BJ.getStrategyNote(c('8,8'), u('A'), { chart: 'H17' }).id, 'pair-8-split', 'surrender off: split');
  assert.equal(BJ.getStrategyNote(c('8,8'), u('10'), { fromSplit: true, handCount: 4 }).id, 'hard-stiff-hit', 'no split at the hand limit: explained as 16');
  assert.equal(BJ.getStrategyNote(c('2,2'), u('5'), { fromSplit: true, handCount: 4 }).id, 'hard-low', 'no split at the hand limit: explained as 4');
  assert.equal(BJ.getStrategyNote(c('5,5'), u('6'), { balance: 0, bet: 1000 }).id, 'hard-9-11-hit', 'cannot afford to double 5,5');
});

test('explanations: soft hand turns hard after a hit, and the link and note follow', async () => {
  reset();
  await start('A 9 5 7 8 3 2');                     // A,5 vs 9; hits 8 then 3; dealer 9,7 draws 2
  await BJ.act('hit');                              // soft 16 vs 9
  assert.deepEqual(why(), { note: 'soft-low-hit', url: `${BJT}/soft/soft-16`, kind: 'ok' });
  await BJ.act('hit');                              // A,5,8 is hard 14 vs 9
  assert.deepEqual(why(), { note: 'hard-stiff-hit', url: `${BJT}/hands/hard-14-vs-9`, kind: 'ok' });
  await BJ.act('stand');                            // A,5,8,3 is hard 17 vs 9: no page, falls back
  assert.deepEqual(why(), { note: 'hard-high-stand', url: `${BJT}/hands`, kind: 'ok' });
  finished();
  assert.equal(S.banner.why.note, BJ.Notes.list.find(n => n.id === 'hard-high-stand').text, 'the note stays up after the round');
});

test('explanations: splits explain the split, then each resulting hand; doubles explain the double', async () => {
  reset();
  await start('8 6 8 10 3 9 2 K');                  // 8,8 vs 6; hands get 3 and 2; dealer 16 draws K
  await BJ.act('split');
  assert.deepEqual(why(), { note: 'pair-8-split', url: `${BJT}/pairs/pair-8s`, kind: 'ok' });
  await BJ.act('double');                           // 8,3 = 11 vs 6, doubling after split
  assert.deepEqual(why(), { note: 'hard-11-double', url: `${BJT}/hands/hard-11-vs-6`, kind: 'ok' });
  await BJ.act('stand');                            // 8,2 = 10 vs 6: should double
  assert.deepEqual(why(), { note: 'hard-10-double', url: `${BJT}/hands/hard-10-vs-6`, kind: 'bad' });
  finished();

  reset();
  await start('A 6 A 10 9 K 5');                    // A,A vs 6: split aces get one card each, no more decisions
  await BJ.act('split');
  assert.deepEqual(why(), { note: 'pair-a-split', url: `${BJT}/pairs/pair-aces`, kind: 'ok' });
  finished();
  assert.deepEqual(why(), { note: 'pair-a-split', url: `${BJT}/pairs/pair-aces`, kind: 'ok' }, 'still explains the split');

  reset();
  await start('6 5 5 10 9 10');                     // 6,5 vs 5 doubles to 20; dealer 15 busts
  await BJ.act('double');
  assert.deepEqual(why(), { note: 'hard-11-double', url: `${BJT}/hands/hard-11-vs-5`, kind: 'ok' });
  finished();
});

test('explanations: insurance gets a note and no link; a new round clears the panel', async () => {
  reset();
  queue = '10 A 10 K'.split(' ');
  S.bet = 0; BJ.addChip(1000);
  await BJ.deal();
  await BJ.answerInsurance(false);
  assert.equal(S.banner.why.noteId, 'insurance');
  assert.equal(S.banner.why.link, null);
  finished();
  queue = '10 7 9 K'.split(' ');                  // 19 vs 7; dealer stands on 17
  S.bet = 0; BJ.addChip(1000);
  await BJ.deal();
  assert.equal(S.banner, null, 'no explanation before the first decision of a round');
  await BJ.act('stand');
  finished();
  assert.deepEqual(why(), { note: 'hard-high-stand', url: `${BJT}/hands`, kind: 'ok' }, 'hard 19 has no page: /hands');
});

test('late surrender is off by default and can be turned on', async () => {
  reset();
  assert.equal(BJ.DEFAULTS.surrender, false);
  await start('10 10 6 7 10');                      // 16 vs 10, first decision
  assert.equal(BJ.availability(S.hands[0].cards, BJ.ctxFor(S.hands[0])).ok.surrender, false, 'not offered');
  BJ.showHint();
  assert.equal(S.hint.action, 'hit');
  await BJ.act('hit');                              // draws 10: bust
  assert.deepEqual(why(), { note: 'hard-stiff-hit', url: `${BJT}/hands/hard-16-vs-10`, kind: 'ok' });
  finished();
  reset(false, true);
  await start('10 10 6 7');
  BJ.showHint();
  assert.equal(S.hint.action, 'surrender');
  await BJ.act('surrender');
  assert.deepEqual(why(), { note: 'hard-stiff-surrender', url: `${BJT}/hands/hard-16-vs-10`, kind: 'ok' });
  finished();
});

test('the dealer hits soft 17 by default, and the panel says when the linked page leads with another play', async () => {
  assert.equal(BJ.DEFAULTS.h17, true);
  const c = t => t.split(',').map(r => ({ r, s: 0 })), u = r => ({ r, s: 0 });
  const cav = (h, up, ctx) => BJ.explain(c(h), u(up), { fromSplit: false, splitAces: false, handCount: 1, balance: 1e9, bet: 1000, ...ctx }).caveat;
  assert.match(cav('A,7', '2', { chart: 'H17', surrender: false }), /^The page shows Stand, for a dealer who stands on soft 17\. At this table: Double\.$/);
  assert.equal(cav('A,7', '2', { chart: 'S17', surrender: false }), '', 'S17: the page agrees');
  assert.equal(cav('A,4,3', '2', { chart: 'H17', surrender: false }), '', 'three cards: no double, both say Stand');
  assert.match(cav('6,5', 'A', { chart: 'H17', surrender: false }), /its rules table shows Double for this table/);
  assert.match(cav('10,6', 'A', { chart: 'S17', surrender: true }), /^Sources differ: bjtheorem\.com says Hit even for this table\.$/);
  assert.equal(cav('10,6', '10', { chart: 'S17', surrender: false }), '');
  reset(true);
  await start('A 2 7 10 5 10');                     // H17 table: soft 18 vs 2 doubles, draws 5; dealer 12 draws 10
  await BJ.act('double');
  assert.match(S.banner.why.caveat, /At this table: Double/);
  finished();
});

test('review fixes: notes fit the dealer rule and whether doubling is allowed', () => {
  const c = t => t.split(',').map(r => ({ r, s: 0 })), u = r => ({ r, s: 0 });
  const base = { fromSplit: false, splitAces: false, handCount: 1, balance: 1e9, bet: 1000, surrender: false };
  const note = (h, up, chart) => BJ.getStrategyNote(c(h), u(up), { ...base, chart });
  // H17, three-card 11 vs A: a hit only because doubling isn't allowed, not the S17 reason.
  assert.equal(note('5,4,2', 'A', 'H17').id, 'hard-9-11-hit');
  assert.equal(note('6,5', 'A', 'S17').id, 'hard-11-hit-vs-a');
  for (const n of BJ.Notes.list) if (/stands on soft 17/i.test(n.text)) assert.equal(n.chart, 'S17', n.id);
  // S17 soft 18 vs 2 with doubling allowed: stand, and the note doesn't promise a double.
  const s18 = note('A,7', '2', 'S17');
  assert.equal(s18.action, 'stand');
  assert.equal(s18.id, 'soft-18-stand-vs-2');
  assert.doesNotMatch(s18.text, /double instead/i);
  assert.equal(note('A,4,3', '4', 'S17').id, 'soft-18-stand-weak', 'three cards: doubling not available');
});
