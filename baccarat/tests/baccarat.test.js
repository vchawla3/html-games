// Baccarat: card values, the third-card rules against the printed chart, exact odds and house edges, payouts,
// coaching and full game flow.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('../../tests/helpers/load-game');

const B = loadGame('baccarat', 'BACCARAT');
const R = { A: 0, 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 7: 6, 8: 7, 9: 8, 10: 9, J: 10, Q: 11, K: 12 };
const SU = { s: 0, h: 1, d: 2, c: 3 };
const cards = str => str.split(' ').map(t => R[t.slice(0, -1)] * 4 + SU[t.slice(-1)]);
const COMM8 = { decks: 8, banker: 'commission', tie: 8 };

test('self-test passes', () => {
  const r = B.selfTest();
  for (const row of r.rows) assert.ok(row.ok, `${row.hand} ${row.note}: got ${row.got}, want ${row.want}`);
});

test('card values and totals', () => {
  assert.deepEqual(cards('As 2h 9d 10c Js Qh Kd').map(B.valueOf), [1, 2, 9, 0, 0, 0, 0]);
  assert.equal(B.total(cards('7s 8h')), 5);
  assert.equal(B.total(cards('Ks Qh')), 0);
  assert.equal(B.total(cards('9s 9h 9d')), 7);
  assert.equal(B.isPair(cards('Ks Kh')), true);
  assert.equal(B.isPair(cards('Ks Qh')), false, 'a pair is the same rank, not the same value');
  const shoe = B.newShoe(8);
  assert.equal(shoe.length, 416);
  for (let c = 0; c < 52; c++) assert.equal(shoe.filter(x => x === c).length, 8);
});

test('drawing rules match the printed chart', () => {
  // Player: draw on 0-5, stand on 6-7, unless either hand has a natural.
  for (let pt = 0; pt < 10; pt++) for (let bt = 0; bt < 10; bt++) {
    const want = pt <= 5 && bt <= 7;
    assert.equal(B.playerDraws(pt, bt), want, `player ${pt} v banker ${bt}`);
    assert.equal(B.playerRule(pt, bt).action, want ? 'draw' : 'stand');
  }
  // Banker, by total (rows) against the Player's third card 0..9 and "stood" (columns). D = draw, S = stand.
  const CHART = [
    'DDDDDDDDDD D',
    'DDDDDDDDDD D',
    'DDDDDDDDDD D',
    'DDDDDDDDSD D',
    'SSDDDDDDSS D',
    'SSSSDDDDSS D',
    'SSSSSSDDSS S',
    'SSSSSSSSSS S'
  ];
  for (let bt = 0; bt < 8; bt++) {
    const row = CHART[bt].replace(' ', '');
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, null].forEach((p3, i) => {
      const want = row[i] === 'D';
      assert.equal(B.bankerDraws(bt, p3), want, `banker ${bt} v third card ${p3}`);
      assert.equal(B.bankerRule(bt, p3).action, want ? 'draw' : 'stand');
    });
  }
  assert.match(B.bankerRule(3, 8).reason, /unless Player’s third card is 8/);
  assert.match(B.playerRule(4, 9).reason, /Banker has a natural 9/);
});

test('playOut deals hands in order and stops on naturals', () => {
  let h = B.playOut(cards('Ks 4d 9h 3c 2s 2h'));          // Player 9 natural
  assert.equal(h.used, 4); assert.equal(B.total(h.player), 9); assert.equal(B.total(h.banker), 7);
  h = B.playOut(cards('As 3d 4h Qc 2c 5s'));               // Player 5 draws 2 -> 7, Banker 3 v 2 draws 5 -> 8
  assert.equal(h.used, 6); assert.equal(B.total(h.player), 7); assert.equal(B.total(h.banker), 8);
  h = B.playOut(cards('2s 3d 2h 3c 8c 5s'));               // Player 4 draws an 8; Banker 6 stands on it
  assert.equal(h.used, 5); assert.equal(h.banker.length, 2);
  h = B.playOut(cards('3s 3d 4h 2c 8c'));                  // Player 7 stands, Banker 5 draws
  assert.equal(h.player.length, 2); assert.equal(h.banker.length, 3);
});

// An independent check of the odds: deal every way through the game's own playOut from a 1-deck count, by brute
// force over ordered card values, and compare with exactOdds' recursion.
test('exact odds equal a brute-force deal through playOut', () => {
  // Build a shoe of card values for a single deck and enumerate the first six cards dealt, weighted exactly.
  const decks = 1, cnt = Array(10).fill(4 * decks); cnt[0] = 16 * decks;
  const rep = v => (v === 0 ? 9 : v - 1) * 4;               // a card with value v: 10 for 0, ace for 1, ...
  const out = { player: 0, banker: 0, tie: 0 };
  let left = 52 * decks;
  const seq = [];
  (function rec(depth, w) {
    if (depth === 6) {
      const h = B.playOut(seq.map(rep));
      const pt = B.total(h.player), bt = B.total(h.banker);
      out[pt > bt ? 'player' : bt > pt ? 'banker' : 'tie'] += w;
      return;
    }
    for (let v = 0; v < 10; v++) {
      if (!cnt[v]) continue;
      const p = cnt[v] / left; cnt[v]--; left--; seq.push(v);
      rec(depth + 1, w * p);
      seq.pop(); cnt[v]++; left++;
    }
  })(0, 1);
  const o = B.exactOdds(1);
  for (const k of ['player', 'banker', 'tie']) assert.ok(Math.abs(out[k] - o[k]) < 1e-12, `${k}: ${out[k]} vs ${o[k]}`);
});

test('exact odds and house edges match the published figures', () => {
  const o8 = B.exactOdds(8);
  assert.equal(o8.banker.toFixed(6), '0.458597');
  assert.equal(o8.player.toFixed(6), '0.446247');
  assert.equal(o8.tie.toFixed(6), '0.095156');
  assert.ok(Math.abs(o8.player + o8.banker + o8.tie - 1) < 1e-9);
  const e = (rules, k) => (100 * B.edges(rules)[k]).toFixed(4);
  assert.equal(e(COMM8, 'banker'), '1.0579');
  assert.equal(e(COMM8, 'player'), '1.2351');
  assert.equal(e(COMM8, 'tie'), '14.3596');
  assert.equal(e({ ...COMM8, tie: 9 }, 'tie'), '4.8440');
  assert.equal(e({ ...COMM8, banker: 'nocomm' }, 'banker'), '1.4581');
  assert.equal(e(COMM8, 'ppair'), '10.3614');
  const C6 = { decks: 6, banker: 'commission', tie: 8 };
  assert.equal(e(C6, 'banker'), '1.0558');
  assert.equal(e(C6, 'player'), '1.2374');
  assert.equal(e(C6, 'tie'), '14.4382');
  assert.equal(e(C6, 'ppair'), '11.2540');
});

test('the best bet: Banker with commission, Player without', () => {
  for (const decks of [6, 8]) for (const tie of [8, 9]) {
    assert.equal(B.bestMain({ decks, banker: 'commission', tie }), 'banker');
    assert.equal(B.bestMain({ decks, banker: 'nocomm', tie }), 'player');
    for (const banker of ['commission', 'nocomm']) {
      const ed = B.edges({ decks, banker, tie }), best = ed[B.bestMain({ decks, banker, tie })];
      for (const k of B.SPOTS) assert.ok(ed[k] >= best, `${k} is never cheaper than the advised bet`);
    }
  }
  assert.match(B.betAdvice(COMM8).reason, /^Bet Banker alone: 1\.06%/);
  assert.match(B.betAdvice({ ...COMM8, banker: 'nocomm' }).reason, /^Bet Player alone: 1\.24%.*Banker 1\.46% \(a winning 6 pays half\)/);
});

test('settlement pays every outcome correctly', () => {
  const all = { player: 1000, banker: 1000, tie: 1000, ppair: 1000, bpair: 1000 };
  // Banker 7 beats Player 5: Banker pays 0.95.
  let r = B.settleRound(cards('2s 3h 10c'), cards('3d 4c'), { banker: 1000 }, COMM8);
  assert.equal(r.winner, 'banker'); assert.equal(r.net, 950);
  // No commission: Banker 7 pays even money, Banker 6 pays half.
  r = B.settleRound(cards('2s 3h 10c'), cards('3d 4c'), { banker: 1000 }, { ...COMM8, banker: 'nocomm' });
  assert.equal(r.net, 1000);
  r = B.settleRound(cards('2s 3h 10c'), cards('3d 3c'), { banker: 1000 }, { ...COMM8, banker: 'nocomm' });
  assert.equal(r.net, 500);
  r = B.settleRound(cards('2s 3h 10c'), cards('3d 3c'), { banker: 1000 }, COMM8);
  assert.equal(r.net, 950, 'with commission a 6 pays like any Banker win');
  // Player wins even money; Banker and Tie lose.
  r = B.settleRound(cards('Ks 9h'), cards('4d 3c'), { player: 1000, banker: 500, tie: 500 }, COMM8);
  assert.equal(r.winner, 'player'); assert.equal(r.net, 1000 - 500 - 500);
  // A tie pushes Player and Banker and pays Tie 8:1 (or 9:1).
  r = B.settleRound(cards('Ks 6h'), cards('Qd 6c'), { player: 1000, banker: 1000, tie: 1000 }, COMM8);
  assert.equal(r.winner, 'tie'); assert.equal(r.net, 8000);
  r = B.settleRound(cards('Ks 6h'), cards('Qd 6c'), { tie: 1000 }, { ...COMM8, tie: 9 });
  assert.equal(r.net, 9000);
  // Pairs pay 11:1 on the first two cards only, win or lose.
  r = B.settleRound(cards('7s 7h 3d'), cards('2d 2c'), all, COMM8);
  assert.equal(r.pays.ppair, 12000); assert.equal(r.pays.bpair, 12000);
  r = B.settleRound(cards('7s 3h 7d'), cards('Kd Qc'), { ppair: 1000, bpair: 1000 }, COMM8);
  assert.equal(r.net, -2000, 'a pair needs the same rank in the first two cards');
  // Every bet is a whole number of cents at every table minimum.
  for (const min of [500, 1000, 2500, 5000, 10000]) for (let m = 1; m <= 50; m++) {
    for (const banker of ['commission', 'nocomm']) for (const bt of [5, 6, 7]) assert.ok(Number.isInteger(B.bankerWin(min * m, bt, { banker })));
  }
});

test('bet grading', () => {
  let g = B.gradeBets({ ...B.emptyBets(), banker: 1000 }, COMM8);
  assert.equal(g.ok, true); assert.match(g.text, /Banker, 1\.06% house edge/);
  assert.equal(g.cost.toFixed(4), (1000 * B.edges(COMM8).banker).toFixed(4));
  g = B.gradeBets({ ...B.emptyBets(), player: 1000 }, COMM8);
  assert.equal(g.ok, false); assert.deepEqual(g.bad, ['player']); assert.match(g.text, /Best: Banker alone/);
  g = B.gradeBets({ ...B.emptyBets(), banker: 1000, tie: 500 }, COMM8);
  assert.equal(g.ok, false); assert.match(g.explain, /Tie 14\.36%/);
  g = B.gradeBets({ ...B.emptyBets(), banker: 1000, player: 1000 }, COMM8);
  assert.equal(g.ok, false); assert.match(g.explain, /both sides/);
  g = B.gradeBets({ ...B.emptyBets(), player: 1000 }, { ...COMM8, banker: 'nocomm' });
  assert.equal(g.ok, true);
  g = B.gradeBets({ ...B.emptyBets(), banker: 1000, bpair: 1000 }, COMM8);
  assert.equal(g.ok, false); assert.deepEqual(g.bad, ['bpair']);
});

async function newSession(seed, extra = {}) {
  const S = B.S;
  B.Rng.seed(seed);
  Object.assign(S.settings, { min: 1000, start: 100000, decks: 8, banker: 'commission', tie: 8, callDraws: true, pauseMistakes: false, vibrate: false, showOptimal: true }, extra);
  S.balance = 1e9; S.phase = 'bet'; S.busy = false; S.bets = B.emptyBets(); S.last = B.emptyBets(); S.spot = null; S.result = null;
  S.session = B.newStats(); S.lifetime = B.newStats(); S.log = []; S.hinted = false; S.hint = null;
  return S;
}
// Play a hand to the end, calling the draws with `pick(rule)`.
async function playHand(pick = r => r.action) {
  const S = B.S;
  await B.deal();
  for (let guard = 0; S.phase !== 'bet'; guard++) {
    assert.ok(guard < 3, 'at most two calls per hand');
    assert.ok(S.phase === 'pcall' || S.phase === 'bcall', 'waiting for a call, got ' + S.phase);
    await B.call(pick(B.ruleFor(S.phase === 'pcall' ? 'player' : 'banker')));
  }
}

test('betting rules: spots, limits, balance, rebet and rebuy', async () => {
  const S = await newSession('bets');
  S.balance = 3000;
  B.addChip(1000); assert.equal(B.betTotal(S.bets), 0, 'no chips until a bet spot is chosen');
  B.selectSpot('ppair'); B.addChip(1000);
  assert.equal(B.betValid(), false, 'a pair bet alone cannot be dealt');
  await B.deal(); assert.equal(S.phase, 'bet');
  B.selectSpot('banker'); B.addChip(1000); B.addChip(1000);
  assert.equal(S.bets.banker, 2000);
  B.addChip(1000); assert.equal(S.bets.banker, 2000, 'cannot bet more than the balance');
  await playHand();
  assert.equal(S.phase, 'bet');
  assert.equal(S.balance, 3000 + S.result.net);
  // Maximum per spot.
  S.balance = 1e9; B.clearBet(); B.selectSpot('tie');
  for (let i = 0; i < 60; i++) B.addChip(1000);
  assert.equal(S.bets.tie, 50000);
  B.clearBet(); assert.equal(B.betTotal(S.bets), 0);
  B.rebet(); assert.deepEqual({ ...S.bets }, { ...S.last });
  // Rebuy only below the table minimum.
  S.balance = 500; B.rebuy(); assert.equal(S.balance, 100000);
  S.balance = 5000; B.rebuy(); assert.equal(S.balance, 5000);
});

test('calls are graded against the rules and the dealer follows the rules regardless', async () => {
  const S = await newSession('calls');
  B.selectSpot('banker'); B.addChip(1000);
  let wrongCalls = 0;
  for (let i = 0; i < 300; i++) {
    const log0 = S.log.length;
    await playHand(r => (i % 3 === 0 ? (wrongCalls++, r.action === 'draw' ? 'stand' : 'draw') : r.action));
    // Whatever was called, the final hands are what the rules deal from the same cards.
    const h = B.playOut([S.player[0], S.banker[0], S.player[1], S.banker[1], ...S.player.slice(2), ...S.banker.slice(2)]);
    assert.deepEqual(h.player, S.player); assert.deepEqual(h.banker, S.banker);
    if (i % 3 === 0) assert.equal(S.banner.kind, 'bad');
    else assert.equal(S.log.length, log0);
  }
  const st = S.session;
  assert.equal(st.cats.bet.n, 300); assert.equal(st.cats.bet.ok, 300);
  assert.equal(st.cats.pdraw.n, 300, 'the Player call is asked every hand, naturals included');
  assert.ok(st.cats.bdraw.n > 150 && st.cats.bdraw.n < 300, 'the Banker call is skipped after a natural');
  assert.equal(st.graded, st.cats.bet.n + st.cats.pdraw.n + st.cats.bdraw.n);
  assert.equal(st.graded - st.optimal, wrongCalls);
});

test('simulation: optimal play grades 100%, frequencies match the exact odds, money is conserved', async () => {
  for (const mode of ['optimal', 'random']) {
    const S = await newSession('sim-' + mode, { callDraws: mode === 'random' });
    const counts = { player: 0, banker: 0, tie: 0 };
    let rounds = 0, hints = 0;
    const net0 = S.session.net, bal0 = S.balance, N = mode === 'optimal' ? 20000 : 4000;
    for (; rounds < N; rounds++) {
      S.bets = B.emptyBets();
      if (mode === 'optimal') { S.bets.banker = 1000; }
      else for (const k of B.SPOTS) if (B.Rng.below(3) === 0) S.bets[k] = 1000 * (1 + B.Rng.below(3));
      if (!B.MAIN.some(k => S.bets[k])) S.bets.player = 1000;
      if (mode === 'optimal' && rounds % 10 === 0) { B.showHint(); assert.equal(S.hint.spot, 'banker'); hints++; }
      const before = S.balance;
      await playHand(r => (B.Rng.below(2) ? 'draw' : 'stand'));
      assert.equal(S.balance - before, S.result.net, 'balance change equals settled net');
      assert.ok(Number.isInteger(S.balance));
      assert.equal(S.player.length + S.banker.length, B.playOut([S.player[0], S.banker[0], S.player[1], S.banker[1], ...S.player.slice(2), ...S.banker.slice(2)]).used);
      counts[S.result.winner]++;
    }
    const st = S.session;
    assert.equal(st.rounds, rounds);
    assert.equal(S.balance - bal0, st.net - net0);
    assert.equal(st.hints, hints);
    if (mode === 'optimal') {
      assert.equal(st.graded, rounds - hints, 'hinted decisions are not graded');
      assert.equal(st.optimal, st.graded);
      assert.equal(S.log.length, 0);
      assert.equal(st.wagered, 1000 * rounds);
      assert.ok(Math.abs(st.cost / st.wagered - B.edges(COMM8).banker) < 1e-12);
      const o = B.exactOdds(8);
      for (const k of ['player', 'banker', 'tie']) {
        const f = counts[k] / rounds, sd = Math.sqrt(o[k] * (1 - o[k]) / rounds);
        assert.ok(Math.abs(f - o[k]) < 4 * sd, `${k} frequency ${f.toFixed(4)} vs exact ${o[k].toFixed(4)}`);
      }
    } else {
      assert.ok(st.optimal < st.graded);
      assert.ok(S.log.length > 0 && S.log.length <= 50);
      for (const c of ['bet', 'pdraw', 'bdraw']) assert.ok(st.cats[c].n > 0 && st.cats[c].ok < st.cats[c].n, c);
    }
  }
});

test('hints: the bet hint and the draw hint, never counted', async () => {
  const S = await newSession('hints');
  B.showHint();
  assert.equal(S.hint.spot, 'banker'); assert.match(S.hint.reason, /Banker alone/);
  B.selectSpot('tie'); B.addChip(1000);
  await B.deal();
  assert.match(S.banner.text, /\(hinted\)$/);
  assert.equal(S.session.graded, 0, 'a hinted bet is not graded');
  assert.equal(S.log.length, 0);
  assert.equal(S.phase, 'pcall');
  B.showHint();
  const rule = B.ruleFor('player');
  assert.equal(S.hint.action, rule.action);
  assert.equal(S.hint.reason, rule.reason);
  await B.call(rule.action === 'draw' ? 'stand' : 'draw');
  assert.equal(S.session.graded, 0);
  assert.equal(S.session.hints, 2);
});

test('review fixes: the hint follows rule changes, calls can be turned off mid-hand', async () => {
  const S = await newSession('review');
  // A bet hint shown at a commission table moves to Player when commission is switched off, and back.
  B.showHint();
  assert.equal(S.hint.spot, 'banker');
  await B.setSetting('banker', 'nocomm');
  assert.equal(S.hint.spot, 'player');
  assert.match(S.hint.reason, /^Bet Player alone/);
  B.selectSpot('player'); B.addChip(1000);
  await B.deal();
  assert.match(S.banner.text, /^Optimal: Player/, 'following the hint is graded optimal');
  while (S.phase !== 'bet') await B.call(B.ruleFor(S.phase === 'pcall' ? 'player' : 'banker').action);
  await B.setSetting('banker', 'commission');
  B.showHint(); assert.equal(S.hint.spot, 'banker');
  await B.setSetting('decks', 6);
  assert.equal(S.hint.spot, 'banker'); assert.match(S.hint.reason, /1\.06%/);
  await B.setSetting('decks', 8);

  // The Banker 3 reason does not tack "otherwise stands" onto "unless".
  assert.doesNotMatch(B.bankerRule(3, 8).reason, /otherwise/);
  assert.match(B.bankerRule(4, 1).reason, /otherwise stands/);

  // Turning the calls off while one is pending finishes the hand without grading it.
  B.clearBet(); B.selectSpot('banker'); B.addChip(1000);
  await B.deal();
  assert.equal(S.phase, 'pcall');
  const graded = S.session.graded;
  await B.setSetting('callDraws', false);
  assert.equal(S.phase, 'bet');
  assert.equal(S.session.graded, graded, 'the skipped calls are not graded');
  const h = B.playOut([S.player[0], S.banker[0], S.player[1], S.banker[1], ...S.player.slice(2), ...S.banker.slice(2)]);
  assert.deepEqual(h.player, S.player); assert.deepEqual(h.banker, S.banker);
  S.settings.callDraws = true;
});

test('pause on mistakes waits for Got it', async () => {
  const S = await newSession('pause', { pauseMistakes: true });
  B.selectSpot('player'); B.addChip(1000);
  for (let i = 0; i < 30; i++) {
    const p = B.deal();
    await new Promise(r => setImmediate(r));
    assert.equal(S.waiting, true, 'a Player bet is a mistake at a commission table');
    B.gotIt(); await p;
    assert.equal(S.waiting, false);
    const r = B.ruleFor('player');
    const q = B.call(r.action === 'draw' ? 'stand' : 'draw');
    await new Promise(r => setImmediate(r));
    assert.equal(S.waiting, true);
    B.gotIt(); await q;
    if (S.phase === 'bcall') await B.call(B.ruleFor('banker').action);
    assert.equal(S.phase, 'bet');
  }
});

test('settings changed mid-hand never touch the stakes or rules on the table', async () => {
  let S = await newSession('mid-hand');
  S.balance = 100000;
  B.selectSpot('banker'); B.addChip(1000);
  await B.deal();
  assert.equal(S.balance, 99000);
  await B.setSetting('min', 2500);
  await B.setSetting('banker', 'nocomm');
  await B.setSetting('tie', 9);
  assert.equal(S.bets.banker, 1000, 'bets survive until the hand ends');
  while (S.phase !== 'bet') await B.call(B.ruleFor(S.phase === 'pcall' ? 'player' : 'banker').action);
  assert.equal(S.result.staked, 1000);
  if (S.result.winner === 'banker') assert.equal(S.result.net, 950, 'the hand settles under the rules it was dealt with');
  assert.deepEqual({ ...S.bets }, B.emptyBets(), 'the new minimum clears bets once the hand settles');
  Object.assign(S.settings, { min: 1000, banker: 'commission', tie: 8 });

  S = await newSession('mid-hand-reset');
  B.answerDialogs(async () => true);
  S.balance = 50000;
  B.selectSpot('banker'); B.addChip(1000);
  await B.deal();
  await B.setSetting('start', 250000);
  assert.equal(S.balance, 49000, 'nothing changes during the hand');
  while (S.phase !== 'bet') await B.call(B.ruleFor(S.phase === 'pcall' ? 'player' : 'banker').action);
  assert.equal(S.balance, 250000);
  await B.setSetting('start', 100000);
  assert.equal(S.balance, 100000);
  B.answerDialogs(async () => false);
  await B.setSetting('start', 500000);
  assert.equal(S.balance, 100000);
  S.settings.start = 100000;
});

test('saved state round-trips and blocked storage is survivable', () => {
  const S = B.S, store = new Map();
  globalThis.localStorage = { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  try {
    S.balance = 123450; S.settings.decks = 6; S.lifetime = B.newStats(); S.lifetime.rounds = 7;
    B.Store.save();
    S.balance = 0; S.settings.decks = 8; S.lifetime = B.newStats();
    B.Store.load();
    assert.equal(S.balance, 123450); assert.equal(S.settings.decks, 6); assert.equal(S.lifetime.rounds, 7); assert.equal(S.storageOK, true);
    globalThis.localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() {} };
    B.Store.load(); assert.equal(S.storageOK, false);
    B.Store.save(); assert.equal(S.storageOK, false);
  } finally { delete globalThis.localStorage; S.settings.decks = 8; }
});
