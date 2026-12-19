#!/usr/bin/env node
// Dealer final-total odds by upcard (infinite deck, after the dealer checks for blackjack), S17 and H17.
// Used to check the figures and words ("busts often", "about half the time") in blackjack/src/notes.json.
// Usage: node scripts/dealer-odds.js
// Dealer final-total distribution, infinite deck, given upcard; conditioned on no dealer blackjack (peek).
const P = r => r === 10 ? 4 / 13 : 1 / 13;
function dist(total, soft, h17, memo = new Map()) {
  const key = total + ',' + soft; if (memo.has(key)) return memo.get(key);
  let t = total, s = soft; if (t > 21 && s) { t -= 10; s = false; }
  let out;
  if (t > 21) out = { bust: 1 };
  else if (t > 17 || (t === 17 && !(s && h17))) out = { [t]: 1 };
  else { out = {}; for (let r = 1; r <= 10; r++) { const d = r === 1 ? (t + 11 > 21 ? dist(t + 1, s, h17, memo) : dist(t + 11, true, h17, memo)) : dist(t + r, s, h17, memo); for (const k in d) out[k] = (out[k] || 0) + P(r) * d[k]; } }
  memo.set(key, out); return out;
}
function upDist(up, h17) {
  const out = {}; let norm = 0;
  for (let r = 1; r <= 10; r++) {
    if ((up === 11 && r === 10) || (up === 10 && r === 1)) continue;   // peeked: no blackjack
    const t0 = up === 11 ? 11 : up, s0 = up === 11;
    const d = r === 1 ? (t0 + 11 > 21 ? dist(t0 + 1, s0, h17) : dist(t0 + 11, true, h17)) : dist(t0 + r, s0, h17);
    for (const k in d) out[k] = (out[k] || 0) + P(r) * d[k]; norm += P(r);
  }
  for (const k in out) out[k] /= norm; return out;
}
const pct = x => (100 * x).toFixed(1) + '%';
for (const h17 of [false, true]) {
  console.log(h17 ? '\nH17' : '\nS17', ' up   17     18     19     20     21     bust   19+(not bust)');
  for (const up of [2, 3, 4, 5, 6, 7, 8, 9, 10, 11]) { const d = upDist(up, h17); console.log(' ', String(up === 11 ? 'A' : up).padStart(2), [17, 18, 19, 20, 21, 'bust'].map(k => pct(d[k] || 0).padStart(6)).join(' '), pct((d[19] || 0) + (d[20] || 0) + (d[21] || 0)).padStart(6)); }
}
