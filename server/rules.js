// Plump – regler. Ett kort är ett heltal: lek*52 + färg*13 + (valör-2)
export const ROUNDS = [10, 9, 8, 7, 6, 5, 5, 6, 7, 8, 9, 10];
export const MAX_SEATS = 10;
export const suit = c => Math.floor((c % 52) / 13);
export const rank = c => (c % 13) + 2;

export function makeDeck(players) {
  const decks = players > 5 ? 2 : 1;
  return Array.from({ length: 52 * decks }, (_, i) => i);
}
export function shuffle(a, rnd = Math.random) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
export const sortHand = h => h.sort((a, b) => ORDER[suit(a)] - ORDER[suit(b)] || rank(a) - rank(b) || a - b);
const ORDER = [0, 1, 3, 2]; // varannan svart/röd i handen

// Följ färg om du kan, annars valfritt kort
export function legalCards(hand, led) {
  if (led == null) return hand.slice();
  const same = hand.filter(c => suit(c) === led);
  return same.length ? same : hand.slice();
}
// Hur starkt ett kort är i sticket: trumf slår allt, sedan utspelad färg, annat är värdelöst
export const strength = (c, led, trump) => trump != null && suit(c) === trump ? 100 + rank(c) : suit(c) === led ? rank(c) : 0;
// Starkast vinner; av två likadana gäller det som lades först
export function trickWinner(trick, trump = null) {
  const led = suit(trick[0].card); let best = trick[0];
  for (const t of trick) if (strength(t.card, led, trump) > strength(best.card, led, trump)) best = t;
  return best.seat;
}
// Given (sist) får inte göra summan jämn med antalet kort
export function forbiddenBid(bids, cards) {
  if (bids.filter(b => b == null).length !== 1) return null;
  const f = cards - bids.reduce((s, b) => s + (b ?? 0), 0);
  return f >= 0 && f <= cards ? f : null;
}
// Högsta budet börjar; vid lika den som sitter närmast efter given
export function firstLeader(bids, dealer) {
  const n = bids.length; let best = (dealer + 1) % n;
  for (let i = 2; i <= n; i++) { const s = (dealer + i) % n; if (bids[s] > bids[best]) best = s; }
  return best;
}
export const points = (bid, tricks) => (bid !== tricks ? 0 : bid === 0 ? 5 : 10 + bid);
