// Texas Hold'em: evaluator, equity, pots, betting rules, coach, and long simulated sessions.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('../../tests/helpers/load-game');

const H = loadGame('holdem', 'HOLDEM');
const S = H.S;
const R = { 2: 0, 3: 1, 4: 2, 5: 3, 6: 4, 7: 5, 8: 6, 9: 7, T: 8, J: 9, Q: 10, K: 11, A: 12 }, SU = { s: 0, h: 1, d: 2, c: 3 };
const cs = s => s.split(' ').map(t => R[t[0]] * 4 + SU[t[1]]);
const BB = 200;

test('self-test passes', () => {
  for (const row of H.selfTest().rows) assert.ok(row.ok, `${row.name}: got ${row.got}, want ${row.want}`);
});

test('five-card evaluator: exact category counts and 7,462 distinct hands', () => {
  const counts = new Array(9).fill(0), distinct = new Set(), h = [0, 0, 0, 0, 0];
  for (let a = 0; a < 52; a++) for (let b = a + 1; b < 52; b++) for (let c = b + 1; c < 52; c++) for (let d = c + 1; d < 52; d++) for (let e = d + 1; e < 52; e++) {
    h[0] = a; h[1] = b; h[2] = c; h[3] = d; h[4] = e;
    const v = H.evaluate(h); counts[v >> 20]++; distinct.add(v);
  }
  assert.deepEqual(counts, [1302540, 1098240, 123552, 54912, 10200, 5108, 3744, 624, 40]);
  assert.equal(distinct.size, 7462);
});

test('seven-card evaluator equals the best of its 21 five-card hands, and matches known frequencies', () => {
  H.Rng.seed('eval7');
  const counts = new Array(9).fill(0), N = 150000;
  for (let i = 0; i < N; i++) {
    const deck = H.Rng.shuffle(Array.from({ length: 52 }, (_, k) => k)), seven = deck.slice(0, 7);
    const v = H.evaluate(seven);
    counts[v >> 20]++;
    if (i < 20000) {
      let best = -1;
      for (let a = 0; a < 7; a++) for (let b = a + 1; b < 7; b++) best = Math.max(best, H.evaluate(seven.filter((_, k) => k !== a && k !== b)));
      assert.equal(v, best, seven.join(','));
    }
  }
  // Probabilities of each category for 7 cards.
  const want = [0.1741, 0.4382, 0.2350, 0.0483, 0.0462, 0.0303, 0.0260, 0.00168, 0.000311];
  want.forEach((p, k) => {
    const se = Math.sqrt(p * (1 - p) / N);
    assert.ok(Math.abs(counts[k] / N - p) < 5 * se + 1e-4, `${H.CAT_NAME[k]}: ${(counts[k] / N).toFixed(4)} vs ${p}`);
  });
});

test('hand names and comparisons', () => {
  const v = s => H.evaluate(cs(s)), name = s => H.handName(v(s));
  assert.equal(name('Ks Kd 8c 8h 7s 7d 2c'), 'Two pair, Kings and Eights');
  assert.equal(name('6s 6d 6c 2h 2s 9d Jc'), 'Full house, Sixes full of Twos');
  assert.equal(name('Ah Kd 9c 7s 4h 3d 2c'), 'Ace high');
  assert.equal(name('Qs Qd Qc Qh 2s 3d 4c'), 'Four Queens');
  assert.ok(v('As Ad Ks Qd 2c') > v('As Ad Kd Jc Tc'), 'pair kickers compare in order');
  assert.ok(v('5s 5d 5c Ah Kd') > v('5h 5d 5c Ah Qd'));
  assert.ok(v('2h 3h 4h 5h 7h') > v('Ts Js Qs Kd Ac'), 'any flush beats any straight');
  assert.ok(v('9s 9d 9c 2h 2d') > v('Ah Kh Qh Jh 9h'), 'full house beats flush');
  assert.equal(v('As Ks Qs Js 9s 2s 3s'), v('As Ks Qs Js 9s'), 'flush uses the top five suited cards');
});

test('starting-hand ranking covers every hand once', () => {
  assert.equal(H.PREFLOP_ORDER.length, 169);
  assert.equal(new Set(H.PREFLOP_ORDER).size, 169);
  assert.equal(H.CLASS_PCT['32o'], 1);
  assert.equal(H.PREFLOP_ORDER[0], 'AA');
  assert.equal(H.classKey(...cs('Kh As')), 'AKo');
  assert.equal(H.classKey(...cs('5d 9d')), '95s');
  assert.equal(H.classKey(...cs('Tc Th')), 'TT');
  let combos = 0;
  for (let a = 0; a < 52; a++) for (let b = a + 1; b < 52; b++) combos++;
  assert.equal(combos, 1326);
});

test('equity estimates match known values', () => {
  const near = (x, want, tol, what) => assert.ok(Math.abs(x - want) < tol, `${what}: ${x.toFixed(3)} vs ${want}`);
  near(H.equity(cs('As Ad'), [], [1], 20000, 'aa'), 0.852, 0.012, 'AA vs a random hand');
  near(H.equity(cs('7s 2d'), [], [1], 20000, '72'), 0.346, 0.012, '72o vs a random hand');
  near(H.equity(cs('As Ad'), [], [1, 1, 1, 1], 20000, 'aa4'), 0.56, 0.02, 'AA vs four random hands');
  assert.equal(H.equity(cs('As Ks'), cs('Qs Js Ts'), [1, 1], 2000, 'royal'), 1, 'royal flush never loses');
  assert.equal(H.equity(cs('7c 2d'), [], [1], 500, 'seed'), H.equity(cs('7c 2d'), [], [1], 500, 'seed'), 'deterministic for a seed');
  const vsAny = H.equity(cs('Ks Kd'), [], [1], 8000, 'k1'), vsTight = H.equity(cs('Ks Kd'), [], [0.03], 8000, 'k2');
  assert.ok(vsTight < vsAny - 0.04, `KK vs a tight range (${vsTight.toFixed(2)}) is worse than vs any hand (${vsAny.toFixed(2)})`);
});

test('pots: side pots, folded money, uncalled bets, split pots and odd chips', () => {
  const pl = (total, folded) => ({ total, folded: !!folded });
  // Uncalled bet: the bettor's extra comes back as a pot only they can win.
  let pots = H.buildPots([pl(1000), pl(400), pl(200, true)]);
  assert.deepEqual(pots.map(p => [p.amount, p.eligible.join('')]), [[1000, '01'], [600, '0']]);
  // Folded players' money stays in the pots they reached.
  pots = H.buildPots([pl(3000, true), pl(5000), pl(5000), pl(1000)]);
  assert.deepEqual(pots.map(p => [p.amount, p.eligible.join('')]), [[4000, '123'], [10000, '12']]);
  // Three-way split of $10 with $1 units: one odd dollar to the first winner left of the button.
  let aw = H.awardPots([{ amount: 1000, eligible: [0, 1, 2] }], [7, 7, 7], 0, 100);
  assert.deepEqual(aw.won, [300, 400, 300]);
  aw = H.awardPots([{ amount: 1000, eligible: [0, 1, 2] }], [7, 7, 7], 2, 100);
  assert.deepEqual(aw.won, [400, 300, 300]);
  // Best hand takes the main pot, the next best the side pot.
  aw = H.awardPots(H.buildPots([pl(1000), pl(3000), pl(3000)]), [9, 5, 4], 0, 100);
  assert.deepEqual(aw.won, [3000, 4000, 0]);
});

function table(opponents, seed) {
  H.Rng.seed(seed);
  Object.assign(S.settings, { opponents, blinds: '1/2', table: 'mixed', pauseMistakes: false, vibrate: false, showOptimal: true });
  S.players = []; S.button = -1; S.phase = 'idle'; S.busy = false; S.waiting = false; S.stack = null; S.handNo = 0;
  S.session = H.newStats(); S.lifetime = H.newStats(); S.log = [];
  H.seatPlayers();
  return S;
}
// Start a hand with hand-picked hole cards and board. order lists seats' hole cards; board is the next 5 (plus burns).
function rig(holes, board) {
  H.startHand();
  const n = S.players.length, { sbSeat } = H.blindSeats();
  S.players.forEach((p, i) => { p.cards = cs(holes[i]); });
  const used = new Set(S.players.flatMap(p => p.cards));
  const b = board ? cs(board) : [];
  b.forEach(c => used.add(c));
  const rest = Array.from({ length: 52 }, (_, k) => k).filter(c => !used.has(c));
  // deck pops from the end: burn, flop x3, burn, turn, burn, river
  const seq = b.length ? [rest[0], b[0], b[1], b[2], rest[1], b[3], rest[2], b[4]] : [];
  S.deck = [...rest.slice(3), ...seq.reverse()];
  void sbSeat; void n;
}

test('blinds, button and action order', () => {
  table(5, 'order');
  H.startHand();
  assert.equal(S.button, 0);
  let { sbSeat, bbSeat } = H.blindSeats();
  assert.deepEqual([sbSeat, bbSeat], [1, 2]);
  assert.equal(S.players[1].streetBet, 100); assert.equal(S.players[2].streetBet, 200);
  assert.equal(S.toAct, 3, 'first to act is left of the big blind');
  assert.ok(S.players.every(p => p.cards.length === 2));
  // Everyone calls, the small blind completes, the big blind has the option.
  for (const i of [3, 4, 5, 0, 1]) { H.applyAction(i, 'call'); S.toAct = H.nextToAct(i); }
  assert.equal(S.toAct, 2);
  assert.ok(H.legal(2).canCheck && H.legal(2).canRaise);
  // Heads-up: the button is the small blind and acts first preflop, last after the flop.
  table(1, 'hu');
  H.startHand();
  ({ sbSeat, bbSeat } = H.blindSeats());
  assert.equal(sbSeat, S.button);
  assert.equal(S.toAct, S.button);
});

test('minimum raises and incomplete all-ins', () => {
  table(2, 'raise');
  H.startHand();                       // button 0, SB 1, BB 2; seat 0 acts first
  assert.equal(S.toAct, 0);
  let L = H.legal(0);
  assert.equal(L.minTo, 400, 'min raise is to two big blinds');
  H.applyAction(0, 'raise', 600);     // raise of 4
  assert.equal(S.minRaise, 400);
  assert.equal(H.legal(1).minTo, 1000, 'the next raise must be at least 4 more');
  // A raise below the minimum is bumped up to it.
  H.applyAction(1, 'raise', 700);
  assert.equal(S.players[1].streetBet, 1000);
  // Seat 2 is short: all-in for 1,200 is only a 200 raise, which does not reopen betting for seats 0 and 1.
  S.players[2].stack = 1200 - S.players[2].streetBet;
  H.applyAction(2, 'raise', 1200);
  assert.equal(S.players[2].allIn, true);
  assert.equal(S.currentBet, 1200);
  assert.equal(S.minRaise, 400, 'incomplete raise leaves the minimum unchanged');
  L = H.legal(0);
  assert.equal(L.canRaise, true, 'seat 0 has not acted since the last full raise (seat 1 re-raised)');
  H.applyAction(0, 'call');
  L = H.legal(1);
  assert.equal(L.canRaise, false, 'seat 1 faces only an incomplete raise');
  assert.equal(L.toCall, 200);
  assert.throws(() => H.applyAction(1, 'check'));
  H.applyAction(1, 'call');
  assert.equal(H.nextToAct(1), -1, 'betting round is complete');
  // Nobody may raise when everyone else is all-in.
  table(1, 'allin');
  H.startHand();
  const other = 1 - S.toAct;
  S.players[other].stack = 0; S.players[other].allIn = true;
  assert.equal(H.legal(S.toAct).canRaise, false);
});

test('raise size buttons are legal and de-duplicated', () => {
  table(5, 'sizes');
  H.startHand();
  const i = S.toAct, opts = H.raiseOptions(i);
  assert.deepEqual(opts.map(o => o.label), ['Min', '3x', 'Pot', 'All-in']);
  assert.deepEqual(opts.map(o => o.to), [400, 600, 700, 20000]);
  for (const o of opts) assert.equal(o.to % 100, 0);
  S.players[i].stack = 300;           // can only go all-in
  const short = H.raiseOptions(i);
  assert.deepEqual(short.map(o => o.label), ['All-in']);
});

test('preflop coach: position, limpers, raises and the big blind', () => {
  const base = { board: [], street: 0, pot: 300, stack: 20000, streetBet: 0, canRaise: true, canCheck: false, bb: BB, nPlayers: 6, raises: 0, limpers: 0, isBB: false, isSB: false, opps: [] };
  const pre = (hand, extra) => H.advise({ ...base, toCall: 200, behind: 5, pos: 'early position', ...extra, cards: cs(hand) });
  assert.equal(pre('As Ad').action, 'raise');
  assert.equal(pre('As Ad').size, '3x');
  assert.equal(pre('Ks Qs').action, 'raise', 'KQs opens from early position');
  assert.equal(pre('Kd 9c').action, 'fold', 'K9o is too weak under the gun');
  assert.equal(pre('Kd 9c', { behind: 2, pos: 'the button' }).action, 'raise', 'K9o opens on the button');
  assert.equal(pre('8s 3d', { behind: 2, pos: 'the button' }).action, 'fold');
  assert.equal(pre('7s 2d', { behind: 0, isBB: true, canCheck: true, toCall: 0 }).action, 'check');
  assert.equal(pre('Ks Kd', { behind: 0, isBB: true, canCheck: true, toCall: 0 }).action, 'raise');
  // Facing one raise.
  assert.equal(pre('Qs Qd', { raises: 1, toCall: 600 }).action, 'raise');
  assert.equal(pre('As Jd', { raises: 1, toCall: 600 }).action, 'call');
  assert.equal(pre('Ts 8s', { raises: 1, toCall: 600 }).action, 'fold');
  assert.equal(pre('Ts 8s', { raises: 1, toCall: 400, isBB: true, behind: 0 }).action, 'call', 'the big blind defends wider at a small price');
  // Facing a 3-bet.
  assert.equal(pre('Ks Kd', { raises: 2, toCall: 1800 }).action, 'raise');
  assert.equal(pre('Js Jd', { raises: 2, toCall: 1800 }).action, 'call');
  assert.equal(pre('As Td', { raises: 2, toCall: 1800 }).action, 'fold');
  // Limpers.
  const limp = pre('9s 8s', { limpers: 2, behind: 2, pos: 'the button' });
  assert.equal(limp.action, 'call');
  assert.ok(limp.accept.has('raise'));
  // The reason explains the decision.
  assert.match(pre('As Ad').reason, /AA is in the top 0.5% of starting hands/);
});

test('postflop coach: equity against pot odds', () => {
  const base = { street: 1, stack: 20000, streetBet: 0, bb: BB, nPlayers: 2, canRaise: true, samples: 3000, seed: 't' };
  const post = (hand, board, extra) => H.advise({ ...base, canCheck: !(extra && extra.toCall), toCall: 0, pot: 1000, opps: [0.3], ...extra, cards: cs(hand), board: cs(board) });
  // The nuts: bet when checked to, raise when bet into.
  assert.equal(post('As Ks', 'Qs Js Ts').action, 'raise');
  assert.equal(post('As Ks', 'Qs Js Ts', { toCall: 500 }).action, 'raise');
  // Nothing on a scary board facing a pot-size bet: fold.
  const air = post('7c 2d', 'Ah Kh Qh 9s 3c', { street: 3, toCall: 1000, pot: 2000 });
  assert.equal(air.action, 'fold');
  assert.match(air.reason, /needs 33%/);
  // A flush draw getting a great price: call.
  const draw = post('As 5s', 'Ks 9s 2d', { toCall: 100, pot: 2000 });
  assert.equal(draw.action, 'call');
  // Middling hand, checked to: equity below the value threshold means check.
  assert.equal(post('8c 7d', 'Ks 8s 2h 3c', { street: 2, opps: [0.15, 0.15, 0.15] }).action, 'check');
  // Cannot raise: never recommend it.
  const noRaise = post('As Ks', 'Qs Js Ts', { canRaise: false, toCall: 500 });
  assert.equal(noRaise.action, 'call');
});

async function playSession(seed, hands, strategy, opponents = 5) {
  table(opponents, seed);
  let reloadCash = 0, rebuyCash = 0, stats = { side: 0, showdowns: 0, allins: 0, decisions: 0 };
  const total0 = S.players.reduce((a, p) => a + p.stack, 0);
  for (let h = 0; h < hands; h++) {
    if (S.players[0].stack < BB) { rebuyCash += 100 * BB - S.players[0].stack; H.rebuy(); }
    for (const p of S.players) if (!p.human && p.stack < BB) reloadCash += 100 * BB - p.stack;
    await H.newHand();
    for (let guard = 0; S.phase === 'player'; guard++) {
      assert.ok(guard < 30, 'too many decisions in one hand');
      const L = H.legal(0), opts = H.raiseOptions(0);
      const a = H.adviceFor(0);
      let kind, to = 0;
      if (strategy === 'coach') kind = a.action;
      else {
        const kinds = ['fold', 'check', 'call', 'raise'].filter(k => k === 'fold' ? !L.canCheck : k === 'check' ? L.canCheck : k === 'call' ? L.canCall : L.canRaise);
        kind = kinds[H.Rng.below(kinds.length)];
      }
      if (kind === 'raise') to = (opts.find(o => o.label === a.size) || opts[H.Rng.below(opts.length)]).to;
      stats.decisions++;
      await H.act(kind, to);
    }
    assert.equal(S.phase, 'done');
    const r = S.result;
    if (r.pots.length > 1) stats.side++;
    if (r.showdown) { stats.showdowns++; assert.equal(S.board.length, 5); }
    if (S.players.some(p => p.allIn)) stats.allins++;
    const total = S.players.reduce((a, p) => a + p.stack, 0);
    assert.equal(total, total0 + reloadCash + rebuyCash, `chips conserved after hand ${h}`);
    for (const p of S.players) { assert.ok(p.stack >= 0 && p.stack % 100 === 0, `${p.name} stack ${p.stack}`); assert.equal(p.streetBet + p.total >= 0, true); }
    assert.equal(r.won.reduce((a, b) => a + b, 0), S.players.reduce((a, p) => a + p.total, 0), 'every chip in the pot is awarded');
    const cards = [...S.board, ...S.players.flatMap(p => p.cards)];
    assert.equal(new Set(cards).size, cards.length, 'no duplicate cards');
  }
  return stats;
}

test('following the coach for 400 hands: every decision graded optimal, chips conserved', async () => {
  const st = await playSession('coach-6max', 400, 'coach');
  assert.equal(S.session.hands, 400);
  assert.ok(S.session.graded > 300);
  assert.equal(S.session.optimal, S.session.graded);
  assert.equal(S.log.length, 0);
  assert.ok(st.showdowns > 20 && st.side > 0, JSON.stringify(st));
});

test('random play for 400 hands heads-up and 3-handed: rules hold, mistakes are logged', async () => {
  for (const [opp, seed] of [[1, 'hu'], [2, 'three']]) {
    const st = await playSession('random-' + seed, 400, 'random', opp);
    assert.ok(st.allins > 0, JSON.stringify(st));
    assert.ok(S.session.optimal < S.session.graded);
    assert.ok(S.log.length > 0 && S.log.length <= 50);
    assert.ok(['Preflop', 'Flop', 'Turn', 'River'].includes(S.log[0].street));
  }
});

test('hints are not graded, and pause on mistakes waits for Got it', async () => {
  table(3, 'hint');
  for (let h = 0; h < 40 && S.session.hints < 3; h++) {
    await H.newHand();
    while (S.phase === 'player') {
      const g = S.session.graded;
      H.showHint();
      assert.ok(S.hint && S.hint.reason.length > 10);
      await H.act(H.adviceFor(0).action, (H.raiseOptions(0)[0] || {}).to);
      assert.equal(S.session.graded, g);
      if (S.banner) assert.match(S.banner.text, /hinted/);
    }
  }
  assert.ok(S.session.hints >= 3);
  S.settings.pauseMistakes = true;
  let paused = 0;
  for (let h = 0; h < 200 && paused < 3; h++) {
    await H.newHand();
    while (S.phase === 'player') {
      const a = H.adviceFor(0), L = H.legal(0);
      const wrong = ['fold', 'check', 'call'].find(k => !a.accept.has(k) && (k === 'fold' ? !L.canCheck : k === 'check' ? L.canCheck : L.canCall));
      if (!wrong) { await H.act(a.action, (H.raiseOptions(0)[0] || {}).to); continue; }
      const p = H.act(wrong);
      await new Promise(r => setImmediate(r));
      assert.equal(S.waiting, true);
      assert.equal(S.banner.kind, 'bad');
      H.gotIt();
      await p;
      paused++;
    }
  }
  assert.ok(paused >= 3);
});

test('stack is saved at the start of a hand in progress', async () => {
  const store = new Map();
  globalThis.localStorage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  table(2, 'store');
  S.players[0].stack = 15000;
  H.startHand();
  S.phase = 'player';
  H.Store.save();
  assert.equal(JSON.parse(store.get('holdem-trainer-v1')).stack, 15000);
  S.phase = 'idle'; S.stack = null;
  H.Store.load();
  assert.equal(S.stack, 15000);
  delete globalThis.localStorage;
});

test('a blinds change made mid-hand waits for the next hand, then reloads opponents', () => {
  // Review: bb() used to read the setting live, so the rest of the hand switched to the new blinds.
  table(2, 'blinds');
  H.startHand(); S.phase = 'player';
  const bots = S.players.slice(1).map(p => p.stack + p.total);
  H.setSetting('blinds', '5/10');
  assert.equal(H.legal(S.toAct).minTo, 400, 'min raise still uses the $2 big blind');
  assert.deepEqual(H.raiseOptions(S.toAct).map(o => o.to).slice(0, 2), [400, 600]);
  assert.deepEqual(S.players.slice(1).map(p => p.stack + p.total), bots, 'no reload mid-hand');
  S.phase = 'done';
  H.startHand();
  const { bbSeat } = H.blindSeats();
  assert.equal(S.players[bbSeat].streetBet, 1000, 'the next hand posts the new big blind');
  assert.equal(S.minRaise, 1000);
  for (const p of S.players.slice(1)) assert.equal(p.stack + p.total, 100000, `${p.name} reloads to 100 big blinds`);
  // Between hands the change is immediate.
  S.phase = 'done';
  H.setSetting('blinds', '1/2');
  assert.ok(S.players.slice(1).every(p => p.stack === 20000));
});

test('a short all-in preflop counts as a raise for the coach', () => {
  // Review: an incomplete all-in raise did not bump pfRaises, so the coach used unopened-pot ranges.
  table(2, 'short');
  H.startHand();                                  // seat 0 acts first
  S.players[0].stack = 300;
  H.applyAction(0, 'raise', 300);
  assert.equal(S.pfRaises, 0, 'not a full raise');
  S.toAct = H.nextToAct(0);
  const v = H.viewFor(S.toAct, 200);
  assert.equal(v.raises, 1);
  assert.equal(v.limpers, 0);
  S.players[S.toAct].cards = cs('7s 2d');
  assert.match(H.advise({ ...v, cards: cs('7s 2d') }).reason, /Facing a raise/);
  assert.equal(S.players[0].pf, 'raise');
});

test('results stats: big blinds won use the blinds of each hand, pots won exclude returned bets', async () => {
  table(1, 'stats-bb');
  let bbNet = 0, won = 0;
  for (const [blinds, size] of [['1/2', 200], ['5/10', 1000]]) {
    H.setSetting('blinds', blinds);
    for (let h = 0; h < 40; h++) {
      if (S.players[0].stack < size) H.rebuy();
      await H.newHand();
      while (S.phase === 'player') await H.act(H.adviceFor(0).action, (H.raiseOptions(0)[1] || H.raiseOptions(0)[0] || {}).to);
      bbNet += S.result.net / size;
      if (S.result.won[0] > S.players[0].total) won++;
    }
  }
  assert.ok(Math.abs(S.session.bbNet - bbNet) < 1e-9);
  assert.equal(S.session.won, won);
  assert.ok(won > 0 && won < 80);
});
