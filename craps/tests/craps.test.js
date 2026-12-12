// Craps: exact house edge of every bet through the real resolver, rule scenarios, coaching, and long random play.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('../../tests/helpers/load-game');

const C = loadGame('craps', 'CRAPS');
const RULES = { min: 500, odds: '345', field12: 3 };

// Push the probability mass of a starting table through the resolver, one roll at a time, until the tracked bet
// has resolved with certainty (to 1e-13). Returns the house edge in percent per bet resolved.
function exactEdge(start, tracked, field12 = 3) {
  const stake = Object.entries(start.bets).filter(([k]) => tracked(k)).reduce((a, [, v]) => a + v, 0);
  let frontier = new Map([[JSON.stringify(start), { st: start, p: 1 }]]);
  let ev = 0, done = 0, guard = 0;
  while (frontier.size) {
    if (++guard > 2000) throw new Error('did not converge');
    const next = new Map();
    for (const { st, p } of frontier.values()) {
      for (let d1 = 1; d1 <= 6; d1++) for (let d2 = 1; d2 <= 6; d2++) {
        const r = C.resolveRoll(st, d1, d2, { field12 }), q = p / 36;
        let net = 0, resolved = false;
        for (const e of r.events) {
          if (!tracked(e.key)) continue;
          if (e.result === 'win') { net += e.paid; resolved = true; }
          else if (e.result === 'lose') { net -= e.stake; resolved = true; }
          else if (e.result === 'return') resolved = true;
        }
        if (resolved) { ev += q * net; done += q; continue; }
        const ns = { point: r.point, bets: r.bets }, key = JSON.stringify(ns);
        const cur = next.get(key);
        if (cur) cur.p += q; else next.set(key, { st: ns, p: q });
      }
    }
    let mass = 0;
    for (const v of next.values()) mass += v.p;
    frontier = mass < 1e-13 ? new Map() : next;
  }
  return -100 * ev / (stake * done);
}

test('self-test passes', () => {
  const r = C.selfTest();
  for (const row of r.rows) assert.ok(row.ok, `${row.name}: got ${row.got}, want ${row.want}`);
});

test('exact house edge of every bet matches the published value', () => {
  const only = k => key => key === k;
  const fam = re => key => re.test(key);
  const cases = [
    ['pass', { point: 0, bets: { pass: 3000 } }, only('pass'), 1.414],
    ['come', { point: 6, bets: { come: 3000 } }, fam(/^come\d*$/), 1.414],
    // Don't bets: 1.403% per bet resolved; the familiar 1.364% counts the bar-12 push as a bet made.
    ['dp', { point: 0, bets: { dp: 3000 } }, only('dp'), 1.403],
    ['dc', { point: 9, bets: { dc: 3000 } }, fam(/^dc\d*$/), 1.403],
    ['passOdds', { point: 6, bets: { pass: 3000, passOdds: 3000 } }, only('passOdds'), 0],
    ['passOdds 4', { point: 4, bets: { pass: 3000, passOdds: 3000 } }, only('passOdds'), 0],
    ['dpOdds 5', { point: 5, bets: { dp: 3000, dpOdds: 6000 } }, only('dpOdds'), 0],
    ['comeOdds 9', { point: 6, bets: { come9: 3000, comeOdds9: 3000 } }, only('comeOdds9'), 0],
    ['dcOdds 8', { point: 0, bets: { dc8: 3000, dcOdds8: 6000 } }, only('dcOdds8'), 0],
    ['place4', { point: 6, bets: { place4: 3000 } }, only('place4'), 6.667],
    ['place5', { point: 6, bets: { place5: 3000 } }, only('place5'), 4.0],
    ['place6', { point: 4, bets: { place6: 3000 } }, only('place6'), 1.515],
    ['place8', { point: 4, bets: { place8: 3000 } }, only('place8'), 1.515],
    ['place9', { point: 4, bets: { place9: 3000 } }, only('place9'), 4.0],
    ['place10', { point: 4, bets: { place10: 3000 } }, only('place10'), 6.667],
    ['hard4', { point: 6, bets: { hard4: 3000 } }, only('hard4'), 11.111],
    ['hard6', { point: 4, bets: { hard6: 3000 } }, only('hard6'), 9.091],
    ['hard8', { point: 4, bets: { hard8: 3000 } }, only('hard8'), 9.091],
    ['hard10', { point: 6, bets: { hard10: 3000 } }, only('hard10'), 11.111],
    ['field', { point: 0, bets: { field: 3000 } }, only('field'), 2.778],
    ['any7', { point: 0, bets: { any7: 3000 } }, only('any7'), 16.667],
    ['craps', { point: 0, bets: { craps: 3000 } }, only('craps'), 11.111],
    ['yo', { point: 0, bets: { yo: 3000 } }, only('yo'), 11.111],
    ['two', { point: 0, bets: { two: 3000 } }, only('two'), 13.889],
    ['three', { point: 0, bets: { three: 3000 } }, only('three'), 11.111],
    ['twelve', { point: 0, bets: { twelve: 3000 } }, only('twelve'), 13.889]
  ];
  for (const [name, start, tracked, want] of cases) {
    const raw = exactEdge(start, tracked), got = Math.abs(raw) < 1e-9 ? 0 : raw;
    assert.equal(got.toFixed(3), want.toFixed(3), `${name}: computed ${got.toFixed(4)}%`);
    // The edge shown on the layout must agree with the computed one.
    const key = Object.keys(start.bets).find(tracked);
    const shown = C.defOf(key, 3).edge;
    const per = /^(dp|dc)\d*$/.test(key) ? got * 35 / 36 : got;
    assert.equal(shown.toFixed(3), per.toFixed(3), `${key} shows ${shown}%`);
  }
  assert.equal(exactEdge({ point: 0, bets: { field: 3000 } }, k => k === 'field', 2).toFixed(3), '5.556');
  assert.equal(C.defOf('field', 2).edge.toFixed(3), '5.556');
});

test('resolver scenarios', () => {
  const R = (bets, point, d1, d2) => C.resolveRoll({ point, bets }, d1, d2, { field12: 3 });
  // A come bet on 8 wins when 8 rolls, and a new come bet then travels to 8.
  let r = R({ come8: 1000, comeOdds8: 1000, come: 500 }, 5, 5, 3);
  assert.deepEqual(r.events.map(e => [e.key, e.result, e.paid]), [['come8', 'win', 1000], ['comeOdds8', 'win', 1200], ['come', 'move', 0]]);
  assert.equal(r.bets.come8, 500);
  assert.equal(r.bets.comeOdds8, undefined);
  // Seven-out: pass, odds, place, hardways and come points lose; don't side wins; the box come bet wins.
  r = R({ pass: 1000, passOdds: 2000, place6: 600, hard8: 100, come9: 500, dc4: 500, dcOdds4: 1000, come: 500 }, 6, 4, 3);
  const res = Object.fromEntries(r.events.map(e => [e.key, e.result]));
  assert.deepEqual(res, { pass: 'lose', passOdds: 'lose', place6: 'lose', hard8: 'lose', come9: 'lose', dc4: 'win', dcOdds4: 'win', come: 'win' });
  assert.equal(r.point, 0);
  assert.deepEqual(Object.keys(r.bets), []);
  // Come-out 7 with leftovers from the last round: place and hardways are off, come odds come back.
  r = R({ place6: 600, hard6: 100, come5: 500, comeOdds5: 1000, pass: 1000 }, 0, 6, 1);
  assert.deepEqual(r.events.map(e => [e.key, e.result]), [['come5', 'lose'], ['comeOdds5', 'return'], ['pass', 'win']]);
  assert.equal(r.bets.place6, 600); assert.equal(r.bets.hard6, 100);
  // Don't Come on 12: push and the bet stays in the box.
  r = R({ dc: 500 }, 8, 6, 6);
  assert.equal(r.events[0].result, 'push'); assert.equal(r.bets.dc, 500);
  // Field: 2 pays double, 5 loses.
  assert.equal(R({ field: 500 }, 0, 1, 1).events[0].paid, 1000);
  assert.equal(R({ field: 500 }, 0, 1, 4).events[0].result, 'lose');
  // Odd payouts round down to the cent: $5 odds on 5 pays $7.50, $7 place 6 pays $8.16.
  assert.equal(R({ pass: 500, passOdds: 500 }, 5, 1, 4).events[1].paid, 750);
  assert.equal(R({ place6: 700 }, 4, 1, 5).events[0].paid, 816);
  // Point made turns the puck off.
  assert.equal(R({ pass: 500 }, 9, 4, 5).point, 0);
  assert.equal(R({}, 9, 3, 3).point, 9);
});

test('odds limits for every setting', () => {
  const max = (key, st, odds) => C.canPlace(key, st, { ...RULES, odds }).max;
  assert.equal(max('passOdds', { point: 4, bets: { pass: 1000 } }, '345'), 3000);
  assert.equal(max('passOdds', { point: 5, bets: { pass: 1000 } }, '345'), 4000);
  assert.equal(max('passOdds', { point: 8, bets: { pass: 1000 } }, '345'), 5000);
  for (const n of [4, 5, 6]) assert.equal(max('dpOdds', { point: n, bets: { dp: 1000 } }, '345'), 6000, 'lay max wins 3-4-5x');
  assert.equal(max('passOdds', { point: 8, bets: { pass: 1000 } }, '2x'), 2000);
  assert.equal(max('dpOdds', { point: 10, bets: { dp: 1000 } }, '1x'), 2000);
  assert.equal(max('comeOdds6', { point: 4, bets: { come6: 1000 } }, '10x'), 10000);
  // A lay at the maximum wins exactly the take-odds maximum.
  for (const n of C.NUMS) {
    const lay = C.layMax(1200, '345', n), win = Math.floor(lay * C.LAY_ODDS[n][0] / C.LAY_ODDS[n][1]);
    assert.equal(win, 1200 * C.oddsMult('345', n));
  }
  const no = (key, st) => C.canPlace(key, st, RULES).ok;
  assert.equal(no('pass', { point: 6, bets: {} }), false);
  assert.equal(no('come', { point: 0, bets: {} }), false);
  assert.equal(no('passOdds', { point: 6, bets: {} }), false);
  assert.equal(no('passOdds', { point: 0, bets: { pass: 500 } }), false);
  assert.equal(no('come6', { point: 6, bets: {} }), false);
  assert.equal(no('place6', { point: 0, bets: {} }), true);
});

function fresh(seed) {
  const S = C.S;
  C.Rng.seed(seed);
  Object.assign(S.settings, { min: 500, start: 100000, odds: '345', field12: 3, pauseMistakes: false, vibrate: false, showOptimal: true });
  Object.assign(S, { balance: 100000, point: 0, bets: {}, chip: 500, pending: [], gradedNow: new Set(), last: null, hist: [], busy: false, waiting: false, forced: [], banner: null, hint: null, hinted: false, log: [] });
  S.session = C.newStats(); S.lifetime = C.newStats();
  return S;
}

test('a full round with rigged dice moves money exactly', async () => {
  const S = fresh('round');
  S.chip = 1000;
  assert.ok(C.placeBet('pass'));
  assert.equal(S.banner.kind, 'ok');
  assert.equal(C.placeBet('come'), false, 'no Come bet on the come-out');
  S.forced = [[2, 4], [5, 3], [1, 4], [3, 3], [6, 1]];
  await C.roll();                                   // 6: point is 6
  assert.equal(S.point, 6);
  S.chip = 10000;
  assert.ok(C.placeBet('passOdds'));                // clamps to 5x = $50
  assert.equal(S.bets.passOdds, 5000);
  assert.equal(C.placeBet('passOdds'), false);
  assert.equal(S.balance, 100000 - 1000 - 5000);
  await C.roll();                                   // 8: nothing
  assert.equal(S.last.events.length, 0);
  S.chip = 1000;
  assert.ok(C.placeBet('come'));
  await C.roll();                                   // 5: come travels to 5
  assert.equal(S.bets.come5, 1000);
  S.chip = 2500;
  assert.ok(C.placeBet('comeOdds5')); assert.ok(C.placeBet('comeOdds5'));
  assert.equal(S.bets.comeOdds5, 4000, '4x on the 5');
  const before = S.balance;
  await C.roll();                                   // 6: pass wins $10, odds win $60
  assert.equal(S.balance - before, 2000 + 5000 + 6000);
  assert.equal(S.point, 0);
  const b2 = S.balance;
  await C.roll();                                   // come-out 7: come 5 loses, come odds return
  assert.equal(S.balance - b2, 4000);
  assert.equal(C.onTable(), 0);
  assert.equal(S.balance, 100000 - 1000 + 1000 + 6000);   // pass +10, odds +60, come -10
  assert.equal(S.session.net, S.balance - 100000);
  assert.equal(S.session.rolls, 5);
  assert.deepEqual(S.hist.map(h => h.kind), ['seven', 'pt', '', '', 'pt']);
});

test('placement: minimums, undo, clear, rebuy and table maximum', () => {
  const S = fresh('place');
  S.chip = 100;
  assert.ok(C.placeBet('field'));
  assert.equal(S.bets.field, 500, 'first chip on a field bet is raised to the minimum');
  assert.ok(C.placeBet('field'));
  assert.equal(S.bets.field, 600);
  assert.ok(C.placeBet('hard6'));
  assert.equal(S.bets.hard6, 100, 'hardways take any chip');
  C.undo(); assert.equal(S.bets.hard6, undefined);
  C.clearNew(); assert.equal(C.onTable(), 0); assert.equal(S.balance, 100000);
  S.chip = 25000;
  assert.ok(C.placeBet('place6'));
  assert.equal(C.placeBet('place6'), false, 'over the 50x maximum');
  assert.match(S.banner.text, /maximum/);
  C.clearNew();
  S.balance = 300; C.rebuy(); assert.equal(S.balance, 100000);
  S.balance = 300; S.bets = { pass: 500 }; C.rebuy(); assert.equal(S.balance, 300, 'no rebuy with money on the table');
});

test('coaching: grades, hints, pause on mistakes', async () => {
  const S = fresh('coach');
  assert.equal(C.advise({ point: 0, bets: {} }, RULES, 1e6).key, 'pass');
  assert.ok(C.placeBet('pass'));
  assert.equal(S.session.graded, 1); assert.equal(S.session.optimal, 1);
  C.placeBet('pass');
  assert.equal(S.session.graded, 1, 'the same spot is graded once per roll');
  C.placeBet('any7');
  assert.equal(S.banner.kind, 'bad'); assert.match(S.banner.text, /16.67%/);
  assert.equal(S.session.optimal, 1); assert.equal(S.session.streak, 0);
  assert.equal(S.log[0].label, 'Any 7');
  C.undo();
  S.forced = [[4, 4]];
  await C.roll();
  // With a point the hint points at odds; a hinted bet is not graded.
  C.showHint();
  assert.equal(S.hint.key, 'passOdds');
  assert.match(S.hint.text, /6:5/);
  const g = S.session.graded;
  C.placeBet('passOdds');
  assert.equal(S.session.graded, g);
  assert.match(S.banner.text, /hinted/);
  S.chip = 50000; C.placeBet('passOdds');
  C.showHint();
  assert.equal(S.hint.key, 'roll');
  assert.equal(S.session.hints, 2);
  // Pause on mistakes blocks play until Got it.
  S.settings.pauseMistakes = true;
  S.chip = 500;
  C.placeBet('field');
  assert.equal(S.waiting, true);
  assert.equal(C.placeBet('place6'), false);
  await C.roll(); assert.equal(S.session.rolls, 1, 'roll is blocked while paused');
  C.gotIt();
  assert.equal(S.waiting, false);
  // A bad bet on the table shows up in the roll hint.
  C.showHint();
  assert.match(S.hint.text, /Field/);
});

test('following the hints only ever makes optimal bets', async () => {
  const S = fresh('follow');
  S.chip = 1000;
  for (let i = 0; i < 3000; i++) {
    if (S.balance < 500 && C.onTable() === 0) C.rebuy();
    for (let guard = 0; ; guard++) {
      assert.ok(guard < 20, 'hint loop');
      const a = C.advise({ point: S.point, bets: S.bets }, S.settings, S.balance);
      if (a.key === 'roll') break;
      assert.ok(C.placeBet(a.key), `advised bet was refused: ${a.key} (${S.banner && S.banner.text}, balance ${S.balance})`);
      if (a.key === 'pass') { S.chip = 2500; }
    }
    S.chip = 1000;
    await C.roll();
  }
  assert.ok(S.session.graded > 1000);
  assert.equal(S.session.optimal, S.session.graded);
  assert.ok(S.session.cats.odds.n > 0 && S.session.cats.line.n > 0);
});

test('random play for 20,000 rolls conserves money and keeps the table valid', async () => {
  const S = fresh('random');
  const keys = ['pass', 'dp', 'come', 'dc', 'passOdds', 'dpOdds', 'field', 'any7', 'craps', 'yo', 'two', 'three', 'twelve',
    ...C.NUMS.map(n => 'place' + n), ...[4, 6, 8, 10].map(n => 'hard' + n), ...C.NUMS.map(n => 'comeOdds' + n), ...C.NUMS.map(n => 'dcOdds' + n)];
  let bank = S.balance, rebuyCash = 0, events = new Set();
  const chips = [100, 500, 2500, 10000];
  for (let i = 0; i < 20000; i++) {
    const n = C.Rng.below(4);
    for (let j = 0; j < n; j++) { S.chip = chips[C.Rng.below(chips.length)]; C.placeBet(keys[C.Rng.below(keys.length)]); }
    if (C.Rng.below(10) === 0) C.undo();
    if (S.balance < 500 && C.onTable() === 0) { rebuyCash += 100000 - S.balance; C.rebuy(); }
    await C.roll();
    for (const e of S.last.events) events.add(e.key.replace(/\d+$/, '') + ':' + e.result);
    for (const [k, v] of Object.entries(S.bets)) {
      assert.ok(Number.isInteger(v) && v > 0, `${k}=${v}`);
      C.defOf(k, 3);
      if (/^d.*Odds/.test(k)) assert.equal(v % C.canPlace(k, S, S.settings).unit, 0, 'lay not in whole units ' + k + '=' + v);
      if (/Odds/.test(k)) assert.ok(k === 'passOdds' ? S.bets.pass : k === 'dpOdds' ? S.bets.dp : S.bets[k.replace('Odds', '')], 'orphan odds ' + k);
    }
    if (S.point === 0) assert.ok(!S.bets.passOdds && !S.bets.dpOdds);
    assert.ok(S.balance >= 0 && Number.isInteger(S.balance));
    assert.equal(S.balance + C.onTable(), bank + rebuyCash + S.session.net, 'money is conserved');
  }
  for (const want of ['pass:win', 'pass:lose', 'dp:push', 'come:move', 'dc:move', 'comeOdds:return', 'comeOdds:win', 'dcOdds:win', 'place:win', 'hard:win', 'field:win', 'twelve:win'])
    assert.ok(events.has(want), 'never saw ' + want);
});

test('table state survives a reload', () => {
  const store = new Map();
  globalThis.localStorage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  const S = fresh('store');
  S.balance = 12345; S.point = 8; S.bets = { pass: 500, passOdds: 2500, bogus: 5, place6: -1 };
  S.settings.odds = '10x';
  C.Store.save();
  Object.assign(S, { balance: 0, point: 0, bets: {} }); S.settings.odds = '1x';
  C.Store.load();
  assert.equal(S.balance, 12345); assert.equal(S.point, 8); assert.equal(S.settings.odds, '10x');
  assert.deepEqual({ ...S.bets }, { pass: 500, passOdds: 2500 });
  assert.equal(S.storageOK, true);
  // Re-review (d): a lay saved by an earlier version in part units is trimmed to whole units, the rest refunded.
  S.balance = 10000; S.point = 6; S.bets = { dp: 1000, dpOdds: 2500, dc5: 1000, dcOdds5: 1000, dc4: 500, dcOdds4: 100 };
  C.Store.save(); C.Store.load();
  assert.deepEqual({ ...S.bets }, { dp: 1000, dpOdds: 2400, dc5: 1000, dcOdds5: 900, dc4: 500 });
  assert.equal(S.balance, 10000 + 100 + 100 + 100);
  delete globalThis.localStorage;
});

test('lay odds go in multiples that pay exactly', () => {
  const S = fresh('lay');
  const unit = { 4: 200, 10: 200, 5: 300, 9: 300, 6: 600, 8: 600 };
  for (const n of C.NUMS) {
    const c = C.canPlace('dpOdds', { point: n, bets: { dp: 1000 } }, RULES);
    assert.equal(c.unit, unit[n]);
    assert.equal(c.max % c.unit, 0);
    // $7 on the flat: the lay maximum is rounded down to a whole unit.
    const odd = C.canPlace('dcOdds' + n, { point: 6, bets: { ['dc' + n]: 700 } }, RULES);
    assert.equal(odd.max % odd.unit, 0);
    assert.ok(odd.max <= C.layMax(700, '345', n));
  }
  S.chip = 500;
  S.point = 6; S.bets = { dp: 1000 }; S.balance = 99000;
  assert.ok(C.placeBet('dpOdds'));
  assert.equal(S.bets.dpOdds, 600, 'a $5 chip lays one $6 unit against the 6');
  assert.ok(C.placeBet('dpOdds'));
  assert.equal(S.bets.dpOdds, 1200);
  S.chip = 2500; assert.ok(C.placeBet('dpOdds'));
  assert.equal(S.bets.dpOdds, 3600, '$25 more rounds down to $24 so the total is a multiple of $6');
  S.chip = 10000; assert.ok(C.placeBet('dpOdds'));
  assert.equal(S.bets.dpOdds, 6000);
  assert.equal(C.placeBet('dpOdds'), false);
  assert.match(S.banner.text, /maximum/);
  // Too little balance for one unit.
  S.bets = { dp: 1000 }; S.balance = 500; S.chip = 500; S.pending = [];
  assert.equal(C.placeBet('dpOdds'), false);
  assert.match(S.banner.text, /multiples of \$6 so it pays exactly/);
  // Every payout on a lay is exact.
  for (const n of C.NUMS) for (let amt = unit[n]; amt <= 6000; amt += unit[n])
    assert.equal(amt * C.LAY_ODDS[n][0] % C.LAY_ODDS[n][1], 0);
  // The hint advises a whole number of units.
  const a = C.advise({ point: 5, bets: { dp: 1000 } }, RULES, 1000);
  assert.equal(a.key, 'dpOdds'); assert.match(a.text, /\$9 more/);
});

test('undo takes a bet back completely, grade and mistake log included', () => {
  const S = fresh('undo');
  S.chip = 500;
  assert.ok(C.placeBet('pass'));
  const snap = JSON.stringify([S.session, S.lifetime]);
  C.placeBet('any7');
  assert.equal(S.session.graded, 2); assert.equal(S.log.length, 1); assert.equal(S.session.streak, 0);
  C.undo();
  assert.equal(S.bets.any7, undefined);
  assert.equal(JSON.stringify([S.session, S.lifetime]), snap, 'stats are as before the bet');
  assert.equal(S.log.length, 0, 'the mistake is gone from the log');
  assert.equal(S.session.streak, 1);
  // Placing it again grades it again.
  C.placeBet('any7');
  assert.equal(S.session.graded, 2); assert.equal(S.log.length, 1);
  // A second chip is not graded; undoing it leaves the grade alone, undoing the first chip reverses it.
  C.placeBet('any7'); assert.equal(S.session.graded, 2);
  C.undo(); assert.equal(S.session.graded, 2); assert.equal(S.bets.any7, 500);
  C.undo(); assert.equal(S.session.graded, 1); assert.equal(S.bets.any7, undefined);
  // An undone hinted bet gives the hint back, so the next placement is still ungraded.
  C.showHint(); assert.equal(S.hint.key, 'roll');
  C.undo(); assert.equal(S.session.graded, 0);
  C.showHint(); assert.equal(S.hint.key, 'pass');
  C.placeBet('pass'); assert.equal(S.session.graded, 0);
  C.undo(); assert.equal(S.hinted, true);
  C.placeBet('pass'); assert.equal(S.session.graded, 0, 'still hinted');
});
