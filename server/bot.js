// Bottarna ser bara sin egen hand och de kort som redan spelats.
import { suit, rank, legalCards, makeDeck, shuffle } from './rules.js';

function policy(hand, trick, need, last) {
  const led = trick.length ? suit(trick[0].card) : null;
  const L = legalCards(hand, led); if (L.length === 1) return L[0];
  let lo = L[0], hi = L[0];
  for (const c of L) { if (rank(c) < rank(lo)) lo = c; if (rank(c) > rank(hi)) hi = c; }
  if (led == null) return need > 0 ? hi : lo;
  if (suit(L[0]) !== led) return need > 0 ? lo : hi;
  let top = 0; for (const t of trick) if (suit(t.card) === led) top = Math.max(top, rank(t.card));
  if (need > 0) {
    if (rank(hi) <= top) return lo;
    if (!last) return hi;
    let w = hi; for (const c of L) if (rank(c) > top && rank(c) < rank(w)) w = c; return w;
  }
  let u = null; for (const c of L) if (rank(c) <= top && (u == null || rank(c) > rank(u))) u = c;
  return u ?? (last ? hi : lo);
}
function winner(tr) { const led = suit(tr[0].card); let b = tr[0]; for (const t of tr) if (suit(t.card) === led && rank(t.card) > rank(b.card)) b = t; return b.seat; }

const guess = (hand, n) => { let e = 0; for (const c of hand) { const r = rank(c); e += r === 14 ? .8 : r === 13 ? .55 : r === 12 ? .3 : r === 11 ? .12 : 0; } return Math.round(e * Math.min(1, 4 / n + .15)); };

// v: {n, me, hand, counts[], bids[], tricks[], trick[], played[], turn, voids[]}
function simulate(v, first, target, unknown) {
  shuffle(unknown); let k = 0;
  const hands = v.counts.map((c, i) => i === v.me ? v.hand.slice() : null);
  for (let i = 0; i < v.n; i++) if (i !== v.me) { hands[i] = unknown.slice(k, k + v.counts[i]); k += v.counts[i]; }
  // byt bort kort i färger som spelaren visat att den saknar
  for (let i = 0; i < v.n; i++) if (i !== v.me && v.voids[i]) for (let q = 0; q < hands[i].length; q++) if (v.voids[i] & (1 << suit(hands[i][q]))) for (let z = k; z < unknown.length; z++) if (!(v.voids[i] & (1 << suit(unknown[z])))) { const t = hands[i][q]; hands[i][q] = unknown[z]; unknown[z] = t; break; }
  const goal = v.bids.map((b, i) => i === v.me ? target : b ?? guess(hands[i], v.n)); const won = v.tricks.slice();
  let trick = v.trick.slice(), turn = v.turn;
  while (true) {
    const h = hands[turn]; if (!h.length) break;
    const c = first != null && turn === v.me ? first : policy(h, trick, goal[turn] - won[turn], trick.length === v.n - 1);
    if (turn === v.me) first = null;
    h.splice(h.indexOf(c), 1); trick.push({ seat: turn, card: c });
    if (trick.length === v.n) { turn = winner(trick); won[turn]++; trick = []; if (won[v.me] > target) return won[v.me]; }
    else turn = (turn + 1) % v.n;
  }
  return won[v.me];
}
const SIMS = { easy: 5, normal: 16, hard: 48 };
const rest = v => { const s = new Set([...v.hand, ...v.played, ...v.trick.map(t => t.card)]); return makeDeck(v.n).filter(c => !s.has(c)); };

export function botBid(v, cards, forbidden, level) {
  if (level === 'easy' && Math.random() < .5) { let b = guess(v.hand, v.n) + (Math.random() < .3 ? 1 : 0); if (b > cards) b = cards; return b === forbidden ? (b > 0 ? b - 1 : 1) : b; }
  const U = rest(v), sims = SIMS[level] ?? 16; let best = null, bs = -1;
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
  if (level === 'easy' && Math.random() < .55) return policy(v.hand, v.trick, need, v.trick.length === v.n - 1);
  const U = rest(v), sims = SIMS[level] ?? 16; let best = L[0], bs = -1e9;
  for (const c of L) {
    let s = 0; for (let i = 0; i < sims; i++) { const w = simulate(v, c, target, U); s += w === target ? 1 : -.05 * Math.abs(w - target); }
    if (s > bs) { bs = s; best = c; }
  }
  return best;
}
