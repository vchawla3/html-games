// Roulette: the bet catalogue, exact house edge of every bet through the real resolver, two-tap inside bets,
// coaching, and long random play.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('../../tests/helpers/load-game');

const R = loadGame('roulette', 'ROULETTE');
const { DZ } = R;
const RULESETS = [
  { wheel: 'european', partage: false },
  { wheel: 'european', partage: true },
  { wheel: 'american', partage: false },
  { wheel: 'american', partage: true }
];

function fresh(seed, settings = {}) {
  const S = R.S;
  R.Rng.seed(seed);
  Object.assign(S.settings, { wheel: 'european', partage: false, min: 500, start: 100000, pauseMistakes: false, vibrate: false, showOptimal: true, speed: 'fast' }, settings);
  Object.assign(S, { balance: 100000, bets: {}, lastBets: null, chip: 500, mode: 'straight', anchor: null, pending: [], gradedNow: new Set(), last: null, hist: [],
    busy: false, waiting: false, spinning: false, forced: [], banner: null, hint: null, hinted: false, log: [] });
  S.session = R.newStats(); S.lifetime = R.newStats();
  return S;
}

test('self-test passes', () => {
  const r = R.selfTest();
  for (const row of r.rows) assert.ok(row.ok, `${row.name}: got ${row.got}, want ${row.want}`);
});

test('wheels: every pocket once, colours alternate, 18 red and 18 black', () => {
  for (const [w, size] of [['european', 37], ['american', 38]]) {
    const order = R.WHEEL[w];
    assert.equal(order.length, size);
    assert.deepEqual([...order].sort((a, b) => a - b), [...R.pocketsOf(w)].sort((a, b) => a - b));
    assert.equal(new Set(order).size, size);
    // Around the wheel, red and black alternate between the green pockets.
    const nums = order.filter(p => R.colorOf(p) !== 'green');
    for (let i = 1; i < nums.length; i++) {
      const gap = order.indexOf(nums[i]) - order.indexOf(nums[i - 1]);
      if (gap === 1) assert.notEqual(R.colorOf(nums[i]), R.colorOf(nums[i - 1]), `${w}: ${nums[i - 1]} and ${nums[i]}`);
    }
  }
  assert.equal(R.RED.size, 18);
  assert.equal(R.WHEEL.american.indexOf(DZ) - R.WHEEL.american.indexOf(0), 19, '00 sits opposite 0');
});

test('bet catalogue: the standard layout and nothing else', () => {
  const kinds = w => { const c = {}; for (const d of R.catalogue(w).values()) c[d.kind] = (c[d.kind] || 0) + 1; return c; };
  assert.deepEqual(kinds('european'), { straight: 37, split: 60, street: 12, corner: 22, line: 11, trio: 2, four: 1, dozen: 3, column: 3, even: 6 });
  assert.deepEqual(kinds('american'), { straight: 38, split: 62, street: 12, corner: 22, line: 11, trio: 3, five: 1, dozen: 3, column: 3, even: 6 });
  for (const w of ['european', 'american']) {
    const pockets = new Set(R.pocketsOf(w));
    for (const d of R.catalogue(w).values()) {
      assert.ok(d.nums.every(p => pockets.has(p)), d.key);
      assert.equal(new Set(d.nums).size, d.nums.length, d.key);
      const want = d.kind === 'five' ? 6 : 36 / d.nums.length - 1;
      assert.equal(d.pay, want, d.key);
      assert.ok(Number.isInteger(d.pay));
      // Inside bets cover neighbours on the layout: every pair of numbers is within one row and one column.
      if (['split', 'corner', 'street', 'line'].includes(d.kind) && d.nums.every(n => n >= 1 && n <= 36)) {
        const rows = d.nums.map(n => Math.ceil(n / 3)), cols = d.nums.map(n => (n - 1) % 3);
        assert.ok(Math.max(...rows) - Math.min(...rows) <= 1 && (d.kind === 'street' || d.kind === 'line' || Math.max(...cols) - Math.min(...cols) <= 1), d.key);
      }
    }
    // Each of the three pairs of even-money bets splits 1-36 in half; dozens and columns each partition 1-36.
    const cover = keys => keys.flatMap(k => R.catalogue(w).get(k).nums).sort((a, b) => a - b).join();
    const all = Array.from({ length: 36 }, (_, i) => i + 1).join();
    for (const pair of [['red', 'black'], ['odd', 'even'], ['low', 'high'], ['d1', 'd2', 'd3'], ['c1', 'c2', 'c3']]) assert.equal(cover(pair), all, pair.join());
  }
  assert.equal(R.catalogue('european').has('sp-0-37'), false);
  assert.equal(R.catalogue('american').has('f4'), false);
  assert.equal(R.catalogue('european').has('tl'), false);
});

test('exact house edge of every bet, by enumerating every pocket through the resolver', () => {
  const seen = {};
  for (const rules of RULESETS) {
    const pockets = R.pocketsOf(rules.wheel);
    for (const d of R.catalogue(rules.wheel).values()) {
      const stake = 1000;
      let ev = 0;
      for (const p of pockets) {
        const [e] = R.resolveSpin({ [d.key]: stake }, p, rules).events;
        assert.equal(e.paid + e.returned - e.stake, R.netOf(e));
        ev += R.netOf(e) / pockets.length;
      }
      const edge = -100 * ev / stake;
      assert.ok(Math.abs(edge - R.defOf(d.key, rules).edge) < 1e-9, `${rules.wheel}/${rules.partage} ${d.key}: computed ${edge}, shown ${R.defOf(d.key, rules).edge}`);
      const tag = `${rules.wheel}${rules.partage ? '+partage' : ''}`;
      (seen[tag] = seen[tag] || new Set()).add(edge.toFixed(3));
    }
  }
  // The published values: 1/37, half that with la partage, 2/38, 3/38 on the top line, 1/38 with surrender.
  assert.deepEqual([...seen.european], ['2.703']);
  assert.deepEqual([...seen['european+partage']].sort(), ['1.351', '2.703']);
  assert.deepEqual([...seen.american].sort(), ['5.263', '7.895']);
  assert.deepEqual([...seen['american+partage']].sort(), ['2.632', '5.263', '7.895']);
});

test('resolver: payouts, la partage and mixed bets', () => {
  const EU = RULESETS[0], EUP = RULESETS[1];
  const r = R.resolveSpin({ 'n-17': 100, 'sp-17-20': 200, 'co-16': 300, red: 500, black: 500, d2: 500, c2: 500, 'ln-13': 600, 'st-16': 100 }, 17, EU);
  const by = Object.fromEntries(r.events.map(e => [e.key, [e.result, e.paid]]));
  assert.deepEqual(by, { 'n-17': ['win', 3500], 'sp-17-20': ['win', 3400], 'co-16': ['win', 2400], red: ['lose', 0], black: ['win', 500], d2: ['win', 1000], c2: ['win', 1000], 'ln-13': ['win', 3000], 'st-16': ['win', 1100] });
  // Zero: only bets covering it win; with la partage even-money bets get half back, others still lose.
  const z = R.resolveSpin({ red: 1000, odd: 500, d1: 500, 'sp-0-3': 100, f4: 100, 'tr-0-2-3': 100 }, 0, EUP);
  assert.deepEqual(z.events.map(e => [e.key, e.result, e.paid + e.returned]),
    [['red', 'half', 500], ['odd', 'half', 250], ['d1', 'lose', 0], ['sp-0-3', 'win', 1800], ['f4', 'win', 900], ['tr-0-2-3', 'win', 1200]]);
  // 00 counts as a zero for surrender, and 0-00 splits pay 17:1.
  const dz = R.resolveSpin({ high: 1000, 'sp-0-37': 100, tl: 100 }, DZ, RULESETS[3]);
  assert.deepEqual(dz.events.map(e => [e.result, e.paid + e.returned]), [['half', 500], ['win', 1800], ['win', 700]]);
  assert.equal(R.resolveSpin({ red: 1000 }, 0, EU).events[0].result, 'lose');
  assert.throws(() => R.resolveSpin({ tl: 100 }, 0, EU), /unknown bet/);
});

test('two-tap inside bets: splits, corners, lines and the zeros', () => {
  const pk = (m, a, b, w = 'european') => R.pairKey(m, a, b, w);
  assert.equal(pk('split', 17, 18), 'sp-17-18');
  assert.equal(pk('split', 20, 17), 'sp-17-20');
  assert.equal(pk('split', 3, 4), null, 'not neighbours across rows');
  assert.equal(pk('split', 17, 21), null, 'diagonal is a corner, not a split');
  assert.equal(pk('split', 0, 3), 'sp-0-3');
  assert.equal(pk('split', 0, 3, 'american'), null);
  assert.equal(pk('split', DZ, 0, 'american'), 'sp-0-37');
  assert.equal(pk('split', DZ, 2, 'american'), 'sp-2-37');
  assert.equal(pk('corner', 21, 17), 'co-17');
  assert.equal(pk('corner', 19, 17), 'co-16');
  assert.equal(pk('corner', 17, 18), null);
  assert.equal(pk('corner', 3, 4), null);
  assert.equal(pk('line', 14, 18), 'ln-13');
  assert.equal(pk('line', 36, 31), 'ln-31');
  assert.equal(pk('line', 1, 7), null);
  assert.deepEqual(R.partners('split', 0, 'american').sort((a, b) => a - b), [1, 2, DZ]);
  assert.deepEqual(R.partners('corner', 1, 'european'), [5]);
  assert.equal(R.partners('split', 17, 'european').length, 4);
  // Every split, corner and line in the catalogue can be made with two taps.
  for (const w of ['european', 'american']) for (const d of R.catalogue(w).values()) {
    if (!['split', 'corner', 'line'].includes(d.kind)) continue;
    const ok = d.nums.some(a => d.nums.some(b => R.pairKey(d.kind, a, b, w) === d.key));
    assert.ok(ok, `${w} ${d.key} cannot be tapped`);
  }
});

test('tapping the layout places the right bets', () => {
  const S = fresh('taps');
  S.chip = 100;
  assert.ok(R.tapNumber(17)); assert.equal(S.bets['n-17'], 100);
  R.setMode('split');
  assert.equal(R.tapNumber(17), false); assert.equal(S.anchor, 17);
  assert.ok(R.tapNumber(20)); assert.equal(S.bets['sp-17-20'], 100); assert.equal(S.anchor, null);
  // A number that is not a neighbour starts over from it.
  R.tapNumber(5); R.tapNumber(30);
  assert.equal(S.anchor, 30); assert.match(S.banner.text, /don't make a split/);
  R.tapNumber(30); assert.equal(S.anchor, null, 'tapping the anchor again cancels');
  R.setMode('corner'); R.tapNumber(1); assert.ok(R.tapNumber(5)); assert.equal(S.bets['co-1'], 100);
  R.setMode('street'); assert.ok(R.tapNumber(35)); assert.equal(S.bets['st-34'], 100);
  assert.equal(R.tapNumber(0), false); assert.match(S.banner.text, /row of three/);
  R.setMode('line'); R.tapNumber(10); assert.ok(R.tapNumber(9)); assert.equal(S.bets['ln-7'], 100);
  R.setMode('corner'); assert.equal(R.tapNumber(0), false); assert.equal(S.anchor, null); assert.match(S.banner.text, /not part of any corner/);
  R.setMode('split'); R.tapNumber(0); assert.ok(R.tapNumber(2)); assert.equal(S.bets['sp-0-2'], 100);
  assert.equal(R.tapNumber(DZ), false, '00 is not on a single-zero layout');
  assert.equal(R.onTable(), 600);
  assert.equal(S.balance, 100000 - 600);
});

test('placement: minimums, maximum, undo, clear, rebet and rebuy', async () => {
  const S = fresh('place');
  S.chip = 100;
  assert.ok(R.placeBet('red'));
  assert.equal(S.bets.red, 500, 'first chip on an outside bet is raised to the minimum');
  assert.ok(R.placeBet('red')); assert.equal(S.bets.red, 600);
  assert.ok(R.placeBet('n-7')); assert.equal(S.bets['n-7'], 100, 'inside bets take any chip');
  R.undo(); assert.equal(S.bets['n-7'], undefined);
  R.clearBets(); assert.equal(R.onTable(), 0); assert.equal(S.balance, 100000);
  S.chip = 10000;
  assert.ok(R.placeBet('d1')); assert.ok(R.placeBet('d1'));
  assert.equal(R.placeBet('d1'), false, 'over the 50x maximum');
  assert.match(S.banner.text, /maximum is \$250/);
  assert.equal(R.placeBet('tl'), false, 'no top line on a single-zero wheel');
  S.chip = 500; R.placeBet('n-0');
  S.forced = [0];
  await R.spin();
  assert.equal(S.balance, 100000 - 20000 - 500 + 500 * 36);
  assert.deepEqual(S.lastBets, { d1: 20000, 'n-0': 500 });
  assert.equal(R.onTable(), 0);
  assert.ok(R.rebet());
  assert.deepEqual({ ...S.bets }, { d1: 20000, 'n-0': 500 });
  assert.equal(S.pending.length, 2);
  assert.equal(R.rebet(), false, 'no rebet with bets on the table');
  R.undo(); R.undo(); assert.equal(R.onTable(), 0);
  S.balance = 1000;
  assert.equal(R.rebet(), false); assert.match(S.banner.text, /Not enough balance/);
  S.balance = 300; R.rebuy(); assert.equal(S.balance, 100000);
  S.balance = 300; S.bets = { 'n-4': 100 }; R.rebuy(); assert.equal(S.balance, 300, 'no rebuy with money on the table');
  // Bets restored from a saved game have no undo entries; Clear still returns them.
  S.bets = { red: 500 }; S.pending = []; R.clearBets(); assert.equal(S.balance, 800);
  S.balance = 100000;
  // Chips over the table maximum for one bet, or over the balance, cannot be selected.
  const was = S.chip; R.selectChip(50000); assert.equal(S.chip, was, '$500 is over the $250 maximum');
  S.settings.min = 100; S.chip = 10000; await R.setSetting('min', 500); assert.equal(S.chip, 10000);
  S.chip = 10000; S.settings.min = 500; await R.setSetting('min', 100); assert.equal(S.chip, 2500, 'the selected chip drops to the largest that fits under $50');
  S.settings.min = 500; S.chip = 10000;
  const bal = S.balance; S.balance = 400; R.selectChip(500); assert.equal(S.chip, 10000, 'no chip larger than the balance'); S.balance = bal;
});

test('a session with rigged spins moves money exactly', async () => {
  const S = fresh('round', { partage: true });
  S.chip = 1000;
  R.placeBet('red'); R.placeBet('odd'); R.placeBet('n-17');
  S.forced = [17, 0, 2, DZ];
  await R.spin();                                         // 17: black, odd
  assert.equal(S.last.net, -1000 + 1000 + 35000);
  assert.equal(S.balance, 100000 + 35000);
  assert.equal(R.rebet(), true);
  await R.spin();                                         // 0: red and odd get half back, 17 loses
  assert.equal(S.last.net, -500 - 500 - 1000);
  assert.deepEqual(S.last.events.map(e => e.result), ['half', 'half', 'lose']);
  assert.equal(S.balance, 100000 + 35000 - 2000);
  assert.equal(S.session.spins, 2);
  assert.equal(S.session.net, 33000);
  assert.equal(S.session.wagered, 6000);
  assert.ok(Math.abs(S.session.expected - (4000 * 0.5 / 37 + 2000 / 37)) < 1e-9);
  await R.spin();                                         // a spin with no bets is allowed and changes nothing
  assert.equal(S.last.net, 0); assert.equal(S.session.spins, 3);
  assert.deepEqual(S.hist, [2, 0, 17]);
  await assert.rejects(R.spin(), /not on this wheel/, '00 cannot come up on a single-zero wheel');
  assert.equal(S.busy, false);
});

test('coaching: grades follow the edge for every rule set', () => {
  // Single zero without la partage: every bet is optimal.
  let S = fresh('coach-eu');
  for (const k of ['n-17', 'sp-17-20', 'red', 'd2', 'f4']) { R.placeBet(k); assert.equal(S.banner.kind, 'ok', k); }
  assert.match(S.banner.text, /the same as every bet here/);
  assert.equal(S.session.optimal, 5);
  // La partage: only even-money bets are optimal.
  S = fresh('coach-partage', { partage: true });
  R.placeBet('black'); assert.equal(S.banner.kind, 'ok'); assert.match(S.banner.text, /1\.35%/);
  R.placeBet('n-17'); assert.equal(S.banner.kind, 'bad'); assert.match(S.banner.text, /2\.70%.*even-money bets cost only 1\.35%/);
  assert.equal(S.log[0].label, 'Straight 17');
  assert.equal(S.session.cats.inside.n, 1); assert.equal(S.session.cats.inside.ok, 0);
  // Double zero: everything costs 5.26% except the top line.
  S = fresh('coach-am', { wheel: 'american' });
  R.placeBet('n-37'); assert.equal(S.banner.kind, 'ok');
  R.placeBet('tl'); assert.equal(S.banner.kind, 'bad'); assert.match(S.banner.text, /7\.89%.*6\.2:1/);
  assert.equal(S.session.streak, 0); assert.equal(S.session.best, 1);
});

test('coaching: hints, the gambler\'s fallacy and pause on mistakes', async () => {
  const S = fresh('hints', { partage: true });
  R.showHint();
  assert.equal(S.hint.key, 'red'); assert.match(S.hint.text, /la partage/);
  const g = S.session.graded;
  R.placeBet('red');
  assert.equal(S.session.graded, g, 'a hinted bet is not graded'); assert.match(S.banner.text, /hinted/);
  R.showHint(); assert.equal(S.hint.key, 'spin'); assert.equal(S.session.hints, 2);
  R.placeBet('black'); R.showHint(); assert.match(S.hint.text, /cancel out/);
  R.clearBets();
  // A run of one colour does not make the other due, and the coach says so.
  S.hist = [2, 4, 6, 8, 11];
  R.placeBet('red');
  assert.match(S.banner.text, /Black has come up 5 times in a row, but Red is not "due"/);
  R.placeBet('black');
  assert.match(S.banner.text, /Black has come up 5 times in a row, but it is not "hot"/);
  assert.equal(R.streakNote('red', [2, 0, 4, 6, 8], S.settings), '', 'a zero breaks the run');
  assert.equal(R.streakNote('n-17', [17, 17, 17, 17], S.settings), '');
  R.clearBets();
  // Pause on mistakes blocks play until Got it.
  S.settings.pauseMistakes = true;
  R.placeBet('n-5');
  assert.equal(S.waiting, true);
  assert.equal(R.placeBet('red'), false);
  await R.spin(); assert.equal(S.session.spins, 0, 'spin is blocked while paused');
  R.gotIt(); assert.equal(S.waiting, false);
  R.showHint(); assert.match(S.hint.text, /^Spin\. 5 costs more than 1\.35%; stick to even-money bets/);
  // American hints steer away from the top line and toward a single-zero wheel.
  assert.match(R.advise({}, { wheel: 'american', partage: false, min: 500 }, 1e6).text, /top line.*single-zero/);
  assert.equal(R.advise({}, { wheel: 'european', partage: false, min: 500 }, 300).key, 'rebuy');
});

test('following the hints only ever makes optimal bets', async () => {
  for (const rules of RULESETS) {
    const S = fresh('follow-' + rules.wheel + rules.partage, rules);
    for (let i = 0; i < 1500; i++) {
      for (let guard = 0; ; guard++) {
        assert.ok(guard < 5, 'hint loop');
        const a = R.advise(S.bets, S.settings, S.balance);
        if (a.key === 'spin') break;
        if (a.key === 'rebuy') { R.rebuy(); continue; }
        S.chip = [...R.CHIPS].reverse().find(c => c <= Math.min(S.balance, 2500)) || 100;   // as a player would
        assert.ok(R.placeBet(a.key), `advised bet was refused: ${a.key} (${S.banner && S.banner.text}, balance ${S.balance})`);
      }
      await R.spin();
    }
    assert.ok(S.session.graded > 1000);
    assert.equal(S.session.optimal, S.session.graded, JSON.stringify(rules));
  }
});

test('random play for 20,000 spins conserves money and matches the edge', async () => {
  for (const rules of [RULESETS[1], RULESETS[2]]) {
    const S = fresh('random-' + rules.wheel, rules);
    const keys = [...R.catalogue(rules.wheel).keys()];
    let rebuyCash = 0, results = new Set();
    const chips = [100, 500, 2500, 10000];
    for (let i = 0; i < 20000; i++) {
      if (S.lastBets && R.Rng.below(4) === 0) R.rebet();
      const n = R.Rng.below(4);
      for (let j = 0; j < n; j++) { S.chip = chips[R.Rng.below(chips.length)]; R.placeBet(keys[R.Rng.below(keys.length)]); }
      if (R.Rng.below(10) === 0) R.undo();
      if (R.Rng.below(50) === 0) R.clearBets();
      if (S.balance < 500 && R.onTable() === 0) { rebuyCash += 100000 - S.balance; R.rebuy(); }
      const before = S.balance + R.onTable();
      await R.spin();
      for (const e of S.last.events) results.add(R.defOf(e.key, rules).kind + ':' + e.result);
      assert.equal(S.balance, before + S.last.net);
      assert.ok(S.balance >= 0 && Number.isInteger(S.balance));
      assert.equal(S.balance, 100000 + rebuyCash + S.session.net, 'money is conserved');
    }
    assert.ok(results.has('straight:win') && results.has('five:win') === (rules.wheel === 'american') && results.has('even:half') === rules.partage, [...results].join());
    // The stats charge each bet its own edge: expected loss over money bet lies between the cheapest and dearest bet.
    const [lo, hi] = R.edgeRange(rules), rate = 100 * S.session.expected / S.session.wagered;
    assert.ok(rate > lo && rate < hi, `${rate}`);
  }
});

test('table state survives a reload, and changing the wheel returns bets', async () => {
  const store = new Map();
  globalThis.localStorage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  const S = fresh('store');
  S.balance = 12345; S.bets = { red: 500, 'n-17': 100, bogus: 5, d1: -1, tl: 100 }; S.lastBets = { c2: 500 }; S.hist = [3, 0, DZ, 17];
  S.settings.partage = true; S.settings.min = 2500;
  R.Store.save();
  Object.assign(S, { balance: 0, bets: {}, lastBets: null, hist: [] }); S.settings.partage = false; S.settings.min = 500;
  R.Store.load();
  assert.equal(S.balance, 12345); assert.equal(S.settings.partage, true); assert.equal(S.settings.min, 2500);
  assert.deepEqual({ ...S.bets }, { red: 500, 'n-17': 100 });
  assert.deepEqual(S.lastBets, { c2: 500 });
  assert.deepEqual(S.hist, [3, 0, 17], '00 is not on a single-zero wheel');
  assert.equal(S.storageOK, true);
  // Bad saved settings fall back to the defaults.
  store.set('roulette-trainer-v1', JSON.stringify({ v: 1, settings: { wheel: 'triple', partage: 'yes', min: 500 }, balance: 1 }));
  R.Store.load();
  assert.equal(S.settings.wheel, 'european'); assert.equal(S.settings.partage, true);
  // Storage that throws is reported, not fatal.
  globalThis.localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() {} };
  R.Store.load(); assert.equal(S.storageOK, false);
  R.Store.save(); assert.equal(S.storageOK, false);
  delete globalThis.localStorage;
  // A new wheel is a new table: bets come back, history and rebet are cleared.
  fresh('wheel');
  R.placeBet('red'); R.placeBet('n-0');
  await R.setSetting('wheel', 'american');
  assert.equal(R.S.balance, 100000); assert.equal(R.onTable(), 0); assert.equal(R.S.lastBets, null);
  assert.ok(R.placeBet('tl'));
});

test('undo takes a bet back completely, grade and mistake log included', () => {
  const S = fresh('undo', { partage: true });
  S.chip = 500;
  assert.ok(R.placeBet('red'));
  const snap = JSON.stringify([S.session, S.lifetime]);
  R.placeBet('n-17');
  assert.equal(S.session.graded, 2); assert.equal(S.log.length, 1); assert.equal(S.session.streak, 0);
  R.undo();
  assert.equal(S.bets['n-17'], undefined);
  assert.equal(JSON.stringify([S.session, S.lifetime]), snap, 'stats are as before the bet');
  assert.equal(S.log.length, 0);
  // A second chip is not graded; undoing it leaves the grade alone, undoing the first chip reverses it.
  R.placeBet('n-17'); R.placeBet('n-17'); assert.equal(S.session.graded, 2);
  R.undo(); assert.equal(S.session.graded, 2); assert.equal(S.bets['n-17'], 500);
  R.undo(); assert.equal(S.session.graded, 1);
  // An undone hinted bet gives the hint back.
  R.undo(); R.showHint(); assert.equal(S.hint.key, 'red');
  R.placeBet('red'); assert.equal(S.session.graded, 0);
  R.undo(); assert.equal(S.hinted, true);
  R.placeBet('red'); assert.equal(S.session.graded, 0, 'still hinted');
});

test('chips sit on the lines between numbers', () => {
  const pos = (k, w = 'european') => R.chipPos(R.catalogue(w).get(k), w).map(v => +v.toFixed(4));
  assert.deepEqual(pos('n-17'), [0.5, +(6.5 / 13).toFixed(4)]);
  assert.deepEqual(pos('sp-17-18'), [+(2 / 3).toFixed(4), +(6.5 / 13).toFixed(4)]);
  assert.deepEqual(pos('sp-17-20'), [0.5, +(7 / 13).toFixed(4)]);
  assert.deepEqual(pos('co-17'), [+(2 / 3).toFixed(4), +(7 / 13).toFixed(4)]);
  assert.deepEqual(pos('st-13'), [0, +(5.5 / 13).toFixed(4)]);
  assert.deepEqual(pos('ln-13'), [0, +(6 / 13).toFixed(4)]);
  assert.deepEqual(pos('sp-0-37', 'american'), [0.5, +(0.5 / 13).toFixed(4)]);
  // No two inside bets share a chip position, so every chip stays visible.
  for (const w of ['european', 'american']) {
    const seen = new Map();
    for (const d of R.catalogue(w).values()) {
      if (!['split', 'street', 'corner', 'line'].includes(d.kind)) continue;
      const key = R.chipPos(d, w).map(v => v.toFixed(4)).join();
      assert.ok(!seen.has(key), `${d.key} overlaps ${seen.get(key)}`);
      seen.set(key, d.key);
    }
  }
});
