// Bottarna ser bara sin egen hand och de kort som redan spelats.
import { suit, rank, strength, trickWinner, legalCards, makeDeck, shuffle } from './rules.js';

function policy(hand, trick, need, last, trump) {
  const led = trick.length ? suit(trick[0].card) : null, L = legalCards(hand, led); if (L.length === 1) return L[0];
  const val = c => rank(c) + (trump != null && suit(c) === trump ? 13 : 0), min = (a, f) => a.reduce((x, y) => f(y) < f(x) ? y : x), max = (a, f) => a.reduce((x, y) => f(y) > f(x) ? y : x);
  if (led == null) return need > 0 ? max(L, val) : min(L, val);
  const st = c => strength(c, led, trump); let top = 0; for (const t of trick) top = Math.max(top, st(t.card));
  const win = L.filter(c => st(c) > top), lose = L.filter(c => st(c) <= top);
  if (need > 0) { if (!win.length) return min(L, val); return last || suit(win[0]) !== led ? min(win, st) : max(win, st); }
  if (lose.length) return max(lose, val);
  return last ? max(win, st) : min(win, st);
}
const suitValue = (hand, s) => { let v = 0; for (const c of hand) if (suit(c) === s) v += 3 + rank(c) / 5; return v; };
const quickTrump = hand => [0, 1, 2, 3].reduce((a, b) => suitValue(hand, b) > suitValue(hand, a) ? b : a);

const guess = (hand, n) => { let e = 0; for (const c of hand) { const r = rank(c); e += r === 14 ? .8 : r === 13 ? .55 : r === 12 ? .3 : r === 11 ? .12 : 0; } return Math.round(e * Math.min(1, 4 / n + .15)); };

// v: {n, me, hand, counts[], bids[], tricks[], trick[], played[], turn, voids[]}
function simulate(v, first, target, unknown) {
  shuffle(unknown); let k = 0;
  const hands = v.counts.map((c, i) => i === v.me ? v.hand.slice() : null);
  for (let i = 0; i < v.n; i++) if (i !== v.me) { hands[i] = unknown.slice(k, k + v.counts[i]); k += v.counts[i]; }
  // byt bort kort i färger som spelaren visat att den saknar
  for (let i = 0; i < v.n; i++) if (i !== v.me && v.voids[i]) for (let q = 0; q < hands[i].length; q++) if (v.voids[i] & (1 << suit(hands[i][q]))) for (let z = k; z < unknown.length; z++) if (!(v.voids[i] & (1 << suit(unknown[z])))) { const t = hands[i][q]; hands[i][q] = unknown[z]; unknown[z] = t; break; }
  const goal = v.bids.map((b, i) => i === v.me ? target : b ?? guess(hands[i], v.n)); const won = v.tricks.slice();
  let trick = v.trick.slice(), turn = v.turn, trump = v.trump ?? null;
  if (v.bidding) { // den som bjuder högst börjar, och väljer trumf om man spelar med det
    let b = turn; for (let i = 1; i < v.n; i++) { const s = (v.turn + i) % v.n; if (goal[s] > goal[b]) b = s; } turn = b; if (v.trumpOn) trump = quickTrump(hands[b]);
  }
  while (true) {
    const h = hands[turn]; if (!h.length) break;
    const c = first != null && turn === v.me ? first : policy(h, trick, goal[turn] - won[turn], trick.length === v.n - 1, trump);
    if (turn === v.me) first = null;
    h.splice(h.indexOf(c), 1); trick.push({ seat: turn, card: c });
    if (trick.length === v.n) { turn = trickWinner(trick, trump); won[turn]++; trick = []; if (won[v.me] > target) return won[v.me]; }
    else turn = (turn + 1) % v.n;
  }
  return won[v.me];
}
const SIMS = { easy: 5, normal: 16, hard: 48 };
const rest = v => { const s = new Set([...v.hand, ...v.played, ...v.trick.map(t => t.card)]); return makeDeck(v.n).filter(c => !s.has(c)); };

export function botBid(v, cards, forbidden, level) {
  if (level === 'easy' && Math.random() < .5) { let b = guess(v.hand, v.n) + (Math.random() < .3 ? 1 : 0); if (b > cards) b = cards; return b === forbidden ? (b > 0 ? b - 1 : 1) : b; }
  v.bidding = true; const U = rest(v), sims = SIMS[level] ?? 16; let best = null, bs = -1;
  const g = guess(v.hand, v.n), lo = Math.max(0, g - 2), hi = Math.min(cards, g + 3);
  for (let b = lo; b <= hi; b++) {
    if (b === forbidden) continue;
    let ok = 0; for (let i = 0; i < sims; i++) if (simulate(v, null, b, U) === b) ok++;
    const s = ok / sims * (b ? 10 + b : 5); if (s > bs) { bs = s; best = b; }
  }
  return best;
}
export function botPlay(v, level) {
  const led = v.trick.length ? suit(v.trick[0].card) : null, L = legalCards(v.hand, led);
  if (L.length === 1) return L[0];
  const target = v.bids[v.me], need = target - v.tricks[v.me];
  if (level === 'easy' && Math.random() < .55) return policy(v.hand, v.trick, need, v.trick.length === v.n - 1, v.trump);
  const U = rest(v), sims = SIMS[level] ?? 16; let best = L[0], bs = -1e9;
  for (const c of L) {
    let s = 0; for (let i = 0; i < sims; i++) { const w = simulate(v, c, target, U); s += w === target ? 1 : -.05 * Math.abs(w - target); }
    if (s > bs) { bs = s; best = c; }
  }
  return best;
}
export function botTrump(v, level) {
  if (level === 'easy') return quickTrump(v.hand);
  const U = rest(v), sims = SIMS[level] ?? 16; let best = quickTrump(v.hand), bs = -1;
  for (const t of [best, 0, 1, 2, 3]) { let ok = 0; for (let i = 0; i < sims; i++) if (simulate({ ...v, trump: t }, null, v.bids[v.me], U) === v.bids[v.me]) ok++; if (ok > bs) { bs = ok; best = t; } }
  return best;
}
