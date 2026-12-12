// Three Card Poker: hand ranking, payouts, the exact Play/Fold strategy, and full game flow.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('../../tests/helpers/load-game');

const T = loadGame('three-card-poker', 'TCP');
const R = { 2: 0, 3: 1, 4: 2, 5: 3, 6: 4, 7: 5, 8: 6, 9: 7, 10: 8, J: 9, Q: 10, K: 11, A: 12 };
const SU = { s: 0, h: 1, d: 2, c: 3 };
const cards = str => str.split(' ').map(t => R[t.slice(0, -1)] * 4 + SU[t.slice(-1)]);

test('self-test passes', () => {
  const r = T.selfTest();
  for (const row of r.rows) assert.ok(row.ok, `${row.hand} ${row.note}: got ${row.got}, want ${row.want}`);
});

test('hand categories and ordering', () => {
  const name = s => T.evaluate(cards(s)).name;
  assert.equal(name('Ah 2c 3d'), 'Straight');
  assert.equal(name('Qh Kc Ad'), 'Straight');
  assert.equal(name('Kh Ac 2d'), 'High card');          // no wrap-around straight
  assert.equal(name('4s 5s 6s'), 'Straight flush');
  assert.equal(name('4s 9s Js'), 'Flush');
  assert.equal(name('7s 7h 2d'), 'Pair');
  assert.equal(name('7s 7h 7d'), 'Three of a kind');
  const s = x => T.evaluate(cards(x)).score;
  // In three-card poker a straight beats a flush.
  assert.ok(s('4h 5c 6d') > s('2s 9s Ks'));
  assert.ok(s('Ah 2c 3d') < s('2h 3c 4d'));             // A-2-3 is the lowest straight
  assert.ok(s('Qh Kc Ad') > s('Jh Qc Kd'));
  assert.ok(s('9s 9h Ad') > s('9c 9d Kh'));              // pair kicker
  assert.ok(s('2s 2h 3d') > s('As Kh Jd'));
  assert.equal(s('Qs 6h 4d'), T.Q64);
  assert.equal(s('Qs 6h 4d'), s('Qc 6d 4h'));            // suits never break ties
});

test('category counts over all 22,100 hands and the Pair Plus edge', () => {
  const tab = T.scoreTable(), counts = [0, 0, 0, 0, 0, 0];
  for (let a = 0; a < 52; a++) for (let b = a + 1; b < 52; b++) for (let c = b + 1; c < 52; c++) counts[tab[T.idx3(a, b, c)] >> 12]++;
  assert.deepEqual(counts, [16440, 3744, 1096, 720, 52, 48]);
  let ev = 0;
  for (let c = 0; c < 6; c++) ev += counts[c] * (T.PAIR_PLUS[c] || -1);
  assert.equal((-100 * ev / 22100).toFixed(2), '7.28');
});

test('exact strategy: EV-optimal decision equals the Q-6-4 rule for every hand, house edge 3.37%', () => {
  let total = 0, n = 0, disagree = [];
  for (let a = 0; a < 52; a++) for (let b = a + 1; b < 52; b++) for (let c = b + 1; c < 52; c++) {
    const r = T.analyze([a, b, c]);
    if (r.action !== r.rule) disagree.push([a, b, c]);
    total += Math.max(r.play, r.fold); n++;
  }
  assert.equal(n, 22100);
  assert.deepEqual(disagree, []);
  // Edge on the Ante, the standard way to quote it.
  assert.equal((-100 * total / n).toFixed(2), '3.37');
});

test('analyze gives sensible EVs at the threshold', () => {
  const q64 = T.analyze(cards('Qs 6h 4d')), q63 = T.analyze(cards('Qs 6h 3d'));
  assert.equal(q64.action, 'play');
  assert.equal(q63.action, 'fold');
  assert.ok(q64.play > -1 && q64.play < -0.9, 'Q-6-4 is only barely better than folding');
  assert.ok(q63.play < -1);
  assert.equal(q64.win + q64.tie + q64.lose + q64.noq, 18424);
  const reason = T.reasonFor(q64, cards('Qs 6h 4d'));
  assert.match(reason, /Q-6-4 high: Play/);
  assert.match(reason, /EV per ante/);
});

test('settlement pays every outcome correctly', () => {
  const bets = { ante: 1000, pp: 500 };
  // Dealer does not qualify: ante 1:1, play pushes.
  let r = T.settleRound(cards('Ks 9h 4d'), cards('Js 8h 2c'), bets, false);
  assert.equal(r.qualifies, false);
  assert.equal(r.ante, 2000); assert.equal(r.play, 1000); assert.equal(r.pp, 0); assert.equal(r.net, 1000 - 500);
  // Player wins with a straight: ante + play 1:1, ante bonus 1:1, pair plus 6:1.
  r = T.settleRound(cards('4s 5h 6d'), cards('Qs 8h 2c'), bets, false);
  assert.equal(r.outcome, 'win');
  assert.equal(r.net, 1000 + 1000 + 1000 + 3000);
  // Player loses but still collects the ante bonus and pair plus on trips.
  r = T.settleRound(cards('9s 9h 9d'), cards('2c 3c 4c'), bets, false);
  assert.equal(r.outcome, 'lose');
  assert.equal(r.bonus, 4000); assert.equal(r.pp, 500 + 15000);
  assert.equal(r.net, -2000 + 4000 + 15000);
  // Tie pushes Ante and Play.
  r = T.settleRound(cards('Qs 6h 4d'), cards('Qc 6d 4h'), { ante: 1000, pp: 0 }, false);
  assert.equal(r.outcome, 'push'); assert.equal(r.net, 0);
  // Fold forfeits Ante and Pair Plus, even holding a pair.
  r = T.settleRound(cards('9s 9h 2d'), cards('Ac Kc Qd'), bets, true);
  assert.equal(r.outcome, 'fold'); assert.equal(r.returned, 0); assert.equal(r.net, -1500);
  // Straight flush: ante bonus 5:1, pair plus 40:1.
  r = T.settleRound(cards('Js Qs Ks'), cards('As Ah 2d'), bets, false);
  assert.equal(r.bonus, 5000); assert.equal(r.pp, 500 + 20000);
});

async function newSession(seed) {
  const S = T.S;
  T.Rng.seed(seed);
  Object.assign(S.settings, { min: 1000, start: 100000, pauseMistakes: false, vibrate: false, showOptimal: true });
  S.balance = 1e9; S.phase = 'bet'; S.busy = false; S.bets = { ante: 0, pp: 0 }; S.last = { ante: 0, pp: 0 }; S.spot = 'ante';
  S.session = T.newStats(); S.lifetime = T.newStats(); S.log = [];
  return S;
}

test('betting rules: minimum, balance reserve for the Play bet, spots, rebet and rebuy', async () => {
  const S = await newSession('bets');
  S.balance = 3000;
  T.addChip(1000); assert.equal(S.bets.ante, 1000);
  T.addChip(1000); assert.equal(S.bets.ante, 1000, 'a 2,000 ante needs 4,000 to cover Play');
  T.selectSpot('pp'); T.addChip(1000); assert.equal(S.bets.pp, 1000);
  T.addChip(1000); assert.equal(S.bets.pp, 1000);
  await T.deal();
  assert.equal(S.phase, 'decide');
  assert.equal(S.balance, 1000);
  assert.equal(S.player.length, 3); assert.equal(S.dealer.length, 3);
  assert.equal(new Set([...S.player, ...S.dealer]).size, 6, 'no duplicate cards');
  await T.decide('play');
  assert.equal(S.phase, 'bet');
  // Rebuy only when the balance cannot cover a minimum Ante plus Play.
  S.balance = 1500; T.rebuy(); assert.equal(S.balance, 100000);
  S.balance = 5000; T.rebuy(); assert.equal(S.balance, 5000);
  T.clearBet(); assert.equal(S.bets.ante + S.bets.pp, 0);
  T.rebet(); assert.equal(S.bets.ante, 1000); assert.equal(S.bets.pp, 1000);
  // Below the minimum the deal is refused.
  T.clearBet(); T.selectSpot('pp'); T.addChip(1000);
  await T.deal(); assert.equal(S.phase, 'bet');
});

test('simulation: optimal play grades 100% and matches the 3.37% edge, money is conserved', async () => {
  for (const mode of ['optimal', 'random']) {
    const S = await newSession('sim-' + mode);
    T.addChip(1000);
    let staked = 0, rounds = 0;
    const net0 = S.session.net, bal0 = S.balance;
    for (; rounds < 4000; rounds++) {
      if (S.bets.ante !== 1000) { T.clearBet(); T.addChip(1000); }
      const before = S.balance;
      await T.deal();
      assert.equal(S.phase, 'decide');
      const a = T.analyze(S.player);
      if (mode === 'optimal' && rounds % 10 === 0) { T.showHint(); assert.equal(S.hint.action, a.action); }
      const pick = mode === 'optimal' ? a.action : (T.Rng.below(2) ? 'play' : 'fold');
      await T.decide(pick);
      assert.equal(S.phase, 'bet');
      assert.equal(S.balance - before, S.result.net, 'balance change equals settled net');
      assert.ok(Number.isInteger(S.balance));
      staked += 1000;
    }
    const st = S.session;
    assert.equal(st.rounds, rounds);
    assert.equal(S.balance - bal0, st.net - net0);
    const hinted = mode === 'optimal' ? rounds / 10 : 0;
    assert.equal(st.graded, rounds - hinted, 'hinted decisions are not graded');
    assert.equal(st.hints, hinted);
    if (mode === 'optimal') {
      assert.equal(st.optimal, st.graded);
      assert.equal(S.log.length, 0);
      const edge = -100 * st.net / staked;
      assert.ok(edge > -2 && edge < 9, `edge ${edge.toFixed(2)}% is far from 3.37%`);
    } else {
      assert.ok(st.optimal < st.graded);
      assert.ok(S.log.length > 0 && S.log.length <= 50);
      assert.ok(st.cats.queen.n > 0);
    }
  }
});

test('pause on mistakes waits for Got it', async () => {
  const S = await newSession('pause');
  S.settings.pauseMistakes = true;
  T.addChip(1000);
  for (let i = 0; i < 50; i++) {
    await T.deal();
    const a = T.analyze(S.player);
    const wrong = a.action === 'play' ? 'fold' : 'play';
    const p = T.decide(wrong);
    await new Promise(r => setImmediate(r));
    assert.equal(S.waiting, true);
    assert.equal(S.banner.kind, 'bad');
    T.gotIt();
    await p;
    assert.equal(S.phase, 'bet');
    assert.equal(S.waiting, false);
  }
});

test('settings changed mid-hand never touch the stakes on the table', async () => {
  // Review: changing the table minimum in the decide phase used to zero the bets after deal() had taken them.
  let S = await newSession('mid-hand-min');
  S.balance = 100000;
  T.addChip(1000); T.selectSpot('pp'); T.addChip(1000);
  await T.deal();
  assert.equal(S.balance, 98000);
  await T.setSetting('min', 2500);
  assert.deepEqual({ ...S.bets }, { ante: 1000, pp: 1000 }, 'bets survive until the hand ends');
  const before = S.balance;
  await T.decide('play');
  assert.equal(S.result.staked, 3000, 'ante, pair plus and play were all at risk');
  assert.equal(S.balance - before, S.result.returned - 1000);
  assert.deepEqual({ ...S.bets }, { ante: 0, pp: 0 }, 'the new minimum clears bets once the hand settles');
  assert.deepEqual({ ...S.last }, { ante: 0, pp: 0 });
  S.settings.min = 1000;

  // Review: "Reset bankroll" confirmed mid-hand used to do nothing; it now applies when the hand settles.
  S = await newSession('mid-hand-reset');
  T.answerDialogs(async () => true);
  S.balance = 50000;
  T.addChip(1000);
  await T.deal();
  await T.setSetting('start', 250000);
  assert.equal(S.balance, 49000, 'nothing changes during the hand');
  await T.decide('fold');
  assert.equal(S.balance, 250000);
  // Between hands the reset is immediate, and declining keeps the balance.
  await T.setSetting('start', 100000);
  assert.equal(S.balance, 100000);
  T.answerDialogs(async () => false);
  await T.setSetting('start', 500000);
  assert.equal(S.balance, 100000);
  S.settings.start = 100000;

  // Re-review (a): the hand settles while the dialog is open, so the reset applies now, not after the next hand.
  S = await newSession('dialog-outlives-hand');
  S.balance = 100000;
  let answer;
  T.answerDialogs(() => new Promise(r => { answer = r; }));
  T.addChip(1000);
  await T.deal();
  const changing = T.setSetting('start', 300000);
  await T.decide('fold');
  assert.equal(S.phase, 'bet');
  answer(true); await changing;
  assert.equal(S.balance, 300000);
  assert.equal(S.pendingReset, false);

  // Re-review (b): a later Keep cancels an earlier Reset during the same hand.
  S = await newSession('keep-cancels-reset');
  S.balance = 100000;
  T.addChip(1000);
  await T.deal();
  T.answerDialogs(async () => true); await T.setSetting('start', 250000);
  T.answerDialogs(async () => false); await T.setSetting('start', 100000);
  await T.decide('fold');
  assert.equal(S.balance, 99000, 'the bankroll is kept');
  S.settings.start = 100000;
});
