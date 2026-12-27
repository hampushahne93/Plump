// Bottarna ser bara sin egen hand, buden och de kort som redan spelats.
// De provspelar resten av omgången många gånger mot tänkbara händer och väljer det som oftast ger rätt antal stick.
import { suit, rank, strength, trickWinner, legalCards, makeDeck, points } from './rules.js';

const LEVEL = { easy: { sims: 14, ms: 25, slip: .22 }, normal: { sims: 90, ms: 90, slip: .05 }, hard: { sims: 420, ms: 220, slip: 0 } };
const lv = l => LEVEL[l] ?? LEVEL.normal;
const val = (c, trump) => rank(c) + (trump != null && suit(c) === trump ? 13 : 0);

// Snabbt, vettigt drag i provspelen. need = stick som saknas, left = kort kvar på hand
function policy(hand, trick, need, last, trump) {
  const n = hand.length; if (n === 1) return hand[0];
  const led = trick.length ? suit(trick[0].card) : null; let has = false; if (led != null) for (let i = 0; i < n; i++) if (suit(hand[i]) === led) { has = true; break; }
  if (led == null) {
    let b = hand[0], bv = val(b, trump); const hi = need > 0;
    for (let i = 1; i < n; i++) { const v = val(hand[i], trump); if (hi ? v > bv : v < bv) { b = hand[i]; bv = v; } } return b;
  }
  let top = 0; for (let i = 0; i < trick.length; i++) { const s = strength(trick[i].card, led, trump); if (s > top) top = s; }
  let wLo = null, wLoS = 1e9, wHi = null, wHiS = -1, lHi = null, lHiV = -1, lLo = null, lLoV = 1e9;
  for (let i = 0; i < n; i++) {
    const c = hand[i]; if (has && suit(c) !== led) continue; const s = strength(c, led, trump), v = val(c, trump);
    if (s > top) { if (s < wLoS) { wLo = c; wLoS = s; } if (s > wHiS) { wHi = c; wHiS = s; } } else { if (v > lHiV) { lHi = c; lHiV = v; } if (v < lLoV) { lLo = c; lLoV = v; } }
  }
  if (need > 0) { if (wLo != null && (need >= n || last || !has || rank(wHi) >= 12)) return last || !has ? wLo : wHi; return lLo ?? wLo; }
  if (lHi != null) return lHi; return last ? wHi : wLo;
}

// Ungefär hur många stick en hand är värd
function worth(hand, n, trump) {
  const len = [0, 0, 0, 0]; for (const c of hand) len[suit(c)]++; const f = Math.min(1.08, .55 + 1.9 / n); let e = 0;
  for (const c of hand) { const s = suit(c), r = rank(c); if (trump === s) e += r >= 13 ? .95 : r >= 11 ? .7 : r >= 8 ? .45 : .28; else { const k = len[s] > 4 ? .8 : 1; e += (r === 14 ? .86 : r === 13 ? .56 : r === 12 ? .32 : r === 11 ? .15 : r === 10 ? .06 : 0) * k * f; } }
  return e;
}
const suitValue = (hand, s) => { let v = 0; for (const c of hand) if (suit(c) === s) v += 3 + rank(c) / 5; return v; };
const quickTrump = hand => { let b = 0, bv = -1; for (let s = 0; s < 4; s++) { const v = suitValue(hand, s); if (v > bv) { bv = v; b = s; } } return b; };

const rest = v => { const s = new Set([...v.hand, ...v.played, ...v.trick.map(t => t.card)]); return makeDeck(v.n).filter(c => !s.has(c)); };

// Dela ut de okända korten: respektera färger som någon visat sig sakna, och välj helst händer som passar buden
function deal(v, U, trump) {
  let best = null, bs = 1e9;
  for (let a = 0; a < 3; a++) {
    for (let i = U.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0, t = U[i]; U[i] = U[j]; U[j] = t; }
    const H = []; let k = 0; for (let i = 0; i < v.n; i++) { if (i === v.me) { H.push(null); continue; } H.push(U.slice(k, k + v.counts[i])); k += v.counts[i]; }
    const spare = U.slice(k); let bad = 0;
    for (let i = 0; i < v.n; i++) if (i !== v.me && v.voids[i]) for (let q = 0; q < H[i].length; q++) if (v.voids[i] & 1 << suit(H[i][q])) {
      let ok = false; const c = H[i][q];
      for (let z = 0; z < spare.length && !ok; z++) if (!(v.voids[i] & 1 << suit(spare[z]))) { H[i][q] = spare[z]; spare[z] = c; ok = true; }
      for (let o = 0; o < v.n && !ok; o++) if (o !== i && o !== v.me && !(v.voids[o] & 1 << suit(c))) for (let z = 0; z < H[o].length; z++) if (!(v.voids[i] & 1 << suit(H[o][z]))) { H[i][q] = H[o][z]; H[o][z] = c; ok = true; break; }
      if (!ok) bad++;
    }
    let s = bad * 4; for (let i = 0; i < v.n; i++) if (i !== v.me && v.bids[i] != null) s += Math.abs(worth(H[i], v.n, trump) - Math.max(0, v.bids[i] - v.tricks[i]));
    if (s < bs) { bs = s; best = H; }
  }
  return best;
}
// Spela klart omgången; ger antal stick för alla
function playout(v, deck, first, goal, turn, trump) {
  const hands = deck.map((h, i) => i === v.me ? v.hand.slice() : h.slice()), won = v.tricks.slice(), n = v.n; let trick = v.trick.slice();
  while (true) {
    const h = hands[turn]; if (!h.length) return won;
    let c; if (first != null && turn === v.me) { c = first; first = null; } else c = policy(h, trick, goal[turn] - won[turn], trick.length === n - 1, trump);
    h.splice(h.indexOf(c), 1); trick.push({ seat: turn, card: c });
    if (trick.length === n) { turn = trickWinner(trick, trump); won[turn]++; trick = []; } else turn = turn + 1 === n ? 0 : turn + 1;
  }
}
function run(level, fn) { const L = lv(level), t0 = performance.now(); let i = 0; for (; i < L.sims; i++) { fn(i); if (i >= 7 && performance.now() - t0 > L.ms) break; } return i; }
const argmax = a => { let b = 0; for (let i = 1; i < a.length; i++) if (a[i] > a[b] + 1e-9) b = i; return b; };

export function botBid(v, cards, forbidden, level) {
  const U = rest(v), g = worth(v.hand, v.n, v.trumpOn ? quickTrump(v.hand) : null), opts = []; for (let b = Math.max(0, Math.floor(g) - 2); b <= Math.min(cards, Math.ceil(g) + 2); b++) if (b !== forbidden) opts.push(b);
  const sc = opts.map(() => 0);
  run(level, () => {
    const D = deal(v, U, null), base = D.map((h, i) => i === v.me ? 0 : v.bids[i] ?? Math.round(worth(h, v.n, v.trumpOn ? quickTrump(h) : null)));
    opts.forEach((b, k) => {
      const goal = base.slice(); goal[v.me] = b; let lead = v.turn; for (let i = 1; i < v.n; i++) { const s = (v.turn + i) % v.n; if (goal[s] > goal[lead]) lead = s; }
      const trump = v.trumpOn ? quickTrump(lead === v.me ? v.hand : D[lead]) : null; if (playout(v, D, null, goal, lead, trump)[v.me] === b) sc[k] += b ? 10 + b : 5;
    });
  });
  if (Math.random() < lv(level).slip) { const o = opts[argmax(sc)] + (Math.random() < .5 ? 1 : -1); if (opts.includes(o)) return o; }
  return opts[argmax(sc)];
}

// Sållar bort drag som aldrig är klokast när man redan har sina stick
export function sensible(v, L) {
  const need = v.bids[v.me] - v.tricks[v.me]; if (need > 0 || L.length === 1) return L; const trump = v.trump ?? null;
  const ends = (cards, low) => { const m = new Map(); for (const c of cards) { const o = m.get(suit(c)); if (o == null || (low ? rank(c) < rank(o) : rank(c) > rank(o))) m.set(suit(c), c); } return [...m.values()]; };
  if (!v.trick.length) { // spela ut lågt, och aldrig ett säkert stick om det finns något annat
    const U = rest(v), boss = c => !U.some(u => suit(u) === suit(c) && rank(u) > rank(c)), low = ends(L, true), safe = low.filter(c => !boss(c)); return safe.length ? safe : low;
  }
  const led = suit(v.trick[0].card); let top = 0; for (const t of v.trick) top = Math.max(top, strength(t.card, led, trump));
  const lose = L.filter(c => strength(c, led, trump) <= top); return lose.length ? ends(lose, false) : L; // slipp sticket och bli av med det högsta
}
export function botPlay(v, level) {
  const L = legalCards(v.hand, v.trick.length ? suit(v.trick[0].card) : null), trump = v.trump ?? null, need = v.bids[v.me] - v.tricks[v.me], C = sensible(v, L); if (C.length === 1) return C[0];
  C.sort((a, b) => val(a, trump) - val(b, trump)); if (need < 0) return v.trick.length ? C[C.length - 1] : C[0];
  if (Math.random() < lv(level).slip) return policy(C, v.trick, need, v.trick.length === v.n - 1, trump);
  const U = rest(v), sc = C.map(() => 0), left = v.hand.length;
  run(level, () => { const D = deal(v, U, trump); C.forEach((c, k) => { const w = playout(v, D, c, v.bids, v.me, trump); let s = w[v.me] === v.bids[v.me] ? points(v.bids[v.me], v.bids[v.me]) : -.4 * Math.abs(w[v.me] - v.bids[v.me]); for (let i = 0; i < v.n; i++) if (i !== v.me && w[i] === v.bids[i]) s -= 1.2 / (v.n - 1); sc[k] += s; }); });
  if (need > left) return C[0]; return C[argmax(sc)];
}
export function botTrump(v, level) {
  const U = rest(v), q = quickTrump(v.hand), T = [q, ...[0, 1, 2, 3].filter(s => s !== q && v.hand.some(c => suit(c) === s))], sc = T.map(() => 0);
  run(level, () => { const D = deal(v, U, null); T.forEach((t, k) => { if (playout(v, D, null, v.bids, v.me, t)[v.me] === v.bids[v.me]) sc[k]++; }); }); return T[argmax(sc)];
}
