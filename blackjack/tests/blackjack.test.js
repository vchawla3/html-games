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

function reset(h17 = false) {
  Object.assign(S.settings, { h17, insurance: true, pauseMistakes: false, vibrate: false, min: 1000, start: 100000, decks: 6 });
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
  reset();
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
