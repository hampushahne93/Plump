import assert from 'assert'; import * as R from '../server/rules.js'; import { botBid, botPlay, botTrump } from '../server/bot.js';
const c = (s, r, d = 0) => d * 52 + s * 13 + r - 2;
assert.deepEqual(R.ROUNDS, [10, 9, 8, 7, 6, 5, 5, 6, 7, 8, 9, 10]);
assert.equal(R.points(0, 0), 5); assert.equal(R.points(2, 2), 12); assert.equal(R.points(10, 10), 20); assert.equal(R.points(2, 3), 0); assert.equal(R.points(0, 1), 0);
assert.equal(R.forbiddenBid([2, 1, 0, null], 5), 2); assert.equal(R.forbiddenBid([4, 3, null], 5), null); assert.equal(R.forbiddenBid([1, null, null], 5), null);
assert.equal(R.firstLeader([2, 3, 3, 1], 1), 2); assert.equal(R.firstLeader([2, 2, 2, 2], 3), 0); assert.equal(R.firstLeader([0, 0, 1], 2), 2);
assert.equal(R.trickWinner([{ seat: 0, card: c(1, 5) }, { seat: 1, card: c(2, 14) }, { seat: 2, card: c(1, 6) }]), 2);
assert.equal(R.trickWinner([{ seat: 3, card: c(1, 14, 1) }, { seat: 1, card: c(1, 14) }]), 3);
assert.equal(R.trickWinner([{ seat: 0, card: c(0, 14) }, { seat: 1, card: c(1, 2) }, { seat: 2, card: c(0, 13) }], 1), 1); assert.equal(R.trickWinner([{ seat: 0, card: c(0, 14) }, { seat: 1, card: c(1, 2) }, { seat: 2, card: c(1, 9) }, { seat: 3, card: c(1, 9, 1) }], 1), 2); assert.equal(R.trickWinner([{ seat: 0, card: c(0, 5) }, { seat: 1, card: c(2, 14) }], 1), 0);
assert.deepEqual(R.legalCards([c(0, 2), c(1, 3)], 1), [c(1, 3)]); assert.equal(R.legalCards([c(0, 2), c(1, 3)], 3).length, 2);
assert.equal(R.makeDeck(5).length, 52); assert.equal(R.makeDeck(6).length, 104);
// bottar mot varandra
for (const tOn of [false, true]) for (const lv of ['easy', 'normal', 'hard']) for (const n of [2, 4, 5, 10]) {
  let hit = 0, tot = 0, ms = 0, mx = 0; for (let g = 0; g < 3; g++) for (const k of [5, 10]) {
    const d = R.shuffle(R.makeDeck(n)), S = Array.from({ length: n }, (_, i) => ({ hand: d.slice(i * k, i * k + k), bid: null, tricks: 0, voids: 0 })); let trick = [], played = [];
    const V = (me, turn) => ({ n, me, hand: S[me].hand, counts: S.map(s => s.hand.length), bids: S.map(s => s.bid), tricks: S.map(s => s.tricks), voids: S.map(s => s.voids), trick, played, turn, trumpOn: tOn, trump }); let trump = null;
    const tm = f => { const t = performance.now(), r = f(), e = performance.now() - t; ms += e; mx = Math.max(mx, e); return r; };
    for (let i = 0; i < n; i++) { const f = R.forbiddenBid(S.map(s => s.bid), k), b = tm(() => botBid(V(i, 0), k, f, lv)); assert(Number.isInteger(b) && b >= 0 && b <= k && b !== f, 'bud ' + b); S[i].bid = b; }
    assert.notEqual(S.reduce((a, s) => a + s.bid, 0), k); let turn = R.firstLeader(S.map(s => s.bid), n - 1);
    if (tOn) { trump = tm(() => botTrump(V(turn, turn), lv)); assert([0, 1, 2, 3].includes(trump)); }
    for (let t = 0; t < k; t++) { for (let j = 0; j < n; j++) { const p = tm(() => botPlay(V(turn, turn), lv)); assert(R.legalCards(S[turn].hand, trick.length ? R.suit(trick[0].card) : null).includes(p)); S[turn].hand.splice(S[turn].hand.indexOf(p), 1); trick.push({ seat: turn, card: p }); turn = (turn + 1) % n; } turn = R.trickWinner(trick, trump); S[turn].tricks++; played.push(...trick.map(t => t.card)); trick = []; }
    assert.equal(S.reduce((a, s) => a + s.tricks, 0), k); for (const s of S) { tot++; if (s.bid === s.tricks) hit++; }
  } console.log(tOn ? 'trumf' : '     ', lv, n + ' spelare: klarade', Math.round(hit / tot * 100) + '%', 'längsta tanke', mx.toFixed(0) + ' ms');
}
// En bot som har sina stick ska aldrig spela ut ett högt kort när den har något lägre
for (const lv of ['easy', 'normal', 'hard']) for (let g = 0; g < 150; g++) {
  const n = 4, v = { n, me: 0, hand: [], counts: [5, 5, 5, 5], bids: [2, 1, 1, 2], tricks: [2, 1, 1, 1], voids: [0, 0, 0, 0], trick: [], turn: 0, trumpOn: g % 2 === 1, trump: g % 2 ? g % 4 : null };
  const d = R.shuffle(R.makeDeck(n).filter(x => R.rank(x) < 14)); v.hand = [c(g % 4, 14), ...d.slice(0, 4)]; v.played = d.slice(4, 24); const p = botPlay(v, lv);
  assert.notEqual(R.rank(p), 14, 'spelade ut ess i onödan'); assert(!v.hand.some(x => R.suit(x) === R.suit(p) && R.rank(x) < R.rank(p)), 'hade lägre i samma färg');
}
// Ligger det redan ett högre kort ska den passa på att bli av med sitt högsta under det
assert.equal(botPlay({ n: 3, me: 2, hand: [c(1, 3), c(1, 12), c(0, 5)], counts: [2, 2, 3], bids: [1, 1, 1], tricks: [0, 0, 1], voids: [0, 0, 0], trick: [{ seat: 0, card: c(1, 13) }, { seat: 1, card: c(1, 4) }], played: [], turn: 2, trump: null }, 'normal'), c(1, 12));
console.log('regler ok');
