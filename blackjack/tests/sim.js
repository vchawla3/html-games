// Headless check: run ?test cases, then play many rounds and verify money and grading invariants.
const fs = require('fs'), vm = require('vm');
const html = fs.readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8');
const json = html.match(/<script type="application\/json" id="strategy">([\s\S]*?)<\/script>/)[1];
const code = html.match(/<script>\n([\s\S]*?)<\/script>/)[1];
const ctx = vm.createContext({ console, setTimeout, crypto: globalThis.crypto, URLSearchParams });
vm.runInContext(code, ctx);
const BJ = ctx.BJ;
BJ.Strategy.load(json);

const t = BJ.selfTest();
for (const r of t.rows) console.log(r.ok ? 'PASS' : 'FAIL', r.n, r.hand, 'vs', r.up, '|', r.note, '|', r.got.join(' / '));
console.log('SELF-TEST', t.pass ? 'PASS' : 'FAIL');
console.log('case 9 reason:', BJ.resolve([{r:'8',s:0},{r:'8',s:1}], {r:'K',s:0}, {chart:'S17',fromSplit:true,splitAces:false,handCount:4,balance:1e9,bet:1000}).reason);
console.log('hint sample :', BJ.resolve([{r:'A',s:0},{r:'7',s:1}], {r:'6',s:0}, {chart:'S17',fromSplit:false,splitAces:false,handCount:1,balance:1e9,bet:1000}).reason);
console.log('hint sample :', BJ.resolve([{r:'6',s:0},{r:'5',s:1}], {r:'5',s:0}, {chart:'S17',fromSplit:false,splitAces:false,handCount:1,balance:0,bet:1000}).reason);

(async () => {
  BJ.headless();
  const S = BJ.S;
  for (const mode of ['optimal', 'random']) for (const h17 of [false, true]) {
    BJ.Shoe.seed('sim-' + mode + h17);
    S.settings.surrender = mode === 'optimal' ? h17 : !h17;   // surrender on and off in each mode
    S.settings.h17 = h17; S.settings.vibrate = false; S.balance = 1e9; S.phase = 'bet'; S.hands = [];
    BJ.applyLive();
    const before = JSON.stringify(S.session);
    let rounds = 0, maxHands = 0, splits = 0, bj = 0, ins = 0;
    const g0 = S.session.graded, o0 = S.session.optimal, net0 = S.session.net, bal0 = S.balance;
    for (; rounds < 20000; rounds++) {
      S.bet = 0; BJ.addChip(1000);
      const p = BJ.deal();
      if (S.phase === 'bet') throw new Error(`deal refused in round ${rounds} (balance ${S.balance})`);
      let guard = 0;
      while (S.phase !== 'bet') {
        if (++guard > 200) throw new Error('stuck in ' + S.phase);
        if (S.phase === 'insurance') { ins++; await BJ.answerInsurance(mode === 'random' && Math.random() < 0.5); }
        else if (S.phase === 'player' && !S.busy) {
          const h = S.hands[S.active], c = BJ.ctxFor(h);
          let a;
          if (mode === 'optimal') a = BJ.resolve(h.cards, S.dealer.cards[0], c).action;
          else { const ok = BJ.availability(h.cards, c).ok; const list = Object.keys(ok).filter(k => ok[k]); a = list[Math.floor(Math.random() * list.length)]; }
          await BJ.act(a);
        } else await new Promise(r => setImmediate(r));
      }
      await p;
      maxHands = Math.max(maxHands, S.hands.length); if (S.hands.length > 1) splits++;
      if (S.hands.length > 4) throw new Error('more than 4 hands');
      if (S.hands[0].tag === 'Blackjack') bj++;
      for (const h of S.hands) {
        if (!h.tag) throw new Error('unsettled hand');
        if (h.fromSplit && h.tag === 'Blackjack') throw new Error('split blackjack paid 3:2');
        if (h.splitAces && h.cards.length !== 2) throw new Error('split ace took extra cards');
      }
      const d = BJ.Hand.info(S.dealer.cards);
      const live = S.hands.some(h => !h.surrendered && !BJ.Hand.info(h.cards).bust);
      const natural = S.dealer.cards.length === 2 && (d.total === 21 || BJ.isBlackjack(S.hands[0]));
      if (live && !natural && (d.total < 17 || (h17 && d.total === 17 && d.soft))) throw new Error('dealer stopped early at ' + d.total);
      if (!h17 && S.dealer.cards.length > 2) { const prev = BJ.Hand.info(S.dealer.cards.slice(0, -1)); if (prev.total >= 17) throw new Error('dealer drew on ' + prev.total); }
      if (!Number.isInteger(S.balance)) throw new Error('non-integer cents');
    }
    const graded = S.session.graded - g0, opt = S.session.optimal - o0, net = S.session.net - net0;
    if (net !== S.balance - bal0) throw new Error('net mismatch');
    if (mode === 'optimal' && graded !== opt) throw new Error('optimal play graded as wrong');
    // A run that stops dealing (e.g. state not reset, balance gone) must not pass quietly.
    if (graded < 1000) throw new Error(`${mode} ${h17 ? 'H17' : 'S17'}: only ${graded} decisions graded in ${rounds} rounds`);
    console.log(mode, h17 ? 'H17' : 'S17', 'rounds', rounds, 'graded', graded, 'optimal', opt, 'maxHands', maxHands, 'splitRounds', splits, 'bj', bj, 'insOffers', ins,
      'edge', (100 * net / (rounds * 1000)).toFixed(2) + '%');
  }
  console.log('SIM OK');
})().catch(e => { console.error('SIM FAIL', e); process.exit(1); });
