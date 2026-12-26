import { randomBytes } from 'crypto';
import { ROUNDS, MAX_SEATS, makeDeck, shuffle, sortHand, legalCards, trickWinner, forbiddenBid, firstLeader, points, suit } from './rules.js';
import { botBid, botPlay, botTrump } from './bot.js';

export const CHARS = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'f1', 'f2', 'f3', 'f4', 'f5', 'f6'];
const BOTS = { m1: 'Robban', m2: 'Göran', m3: 'Malik', m4: 'Lennart', m5: 'Micke', m6: 'Sam', f1: 'Sanna', f2: 'Jessica', f3: 'Tove', f4: 'Annika', f5: 'Linnea', f6: 'Nadia' };
const FAST = +process.env.FAST || 1; const T = ms => ms / FAST;
const pick = a => a[Math.floor(Math.random() * a.length)];
const id = () => randomBytes(12).toString('hex');

export class Room {
  constructor(code, opts, onEmpty) {
    Object.assign(this, { code, onEmpty, solo: !!opts.solo, trumpOn: opts.trump === true, trump: null, level: ['easy', 'normal', 'hard'].includes(opts.level) ? opts.level : 'normal', size: Math.min(MAX_SEATS, Math.max(2, opts.size | 0 || 4)) });
    this.seats = []; this.waiting = []; this.phase = 'lobby'; this.host = null; this.history = []; this.timers = {}; this.seq = 0; this.touch();
  }
  touch() { this.last = Date.now(); }
  humans() { return this.seats.filter(s => !s.bot && s.ws); }
  later(name, ms, fn) { clearTimeout(this.timers[name]); this.timers[name] = setTimeout(() => { try { fn(); } catch (e) { console.error(e); } }, ms); }
  stop() { for (const k in this.timers) clearTimeout(this.timers[k]); }

  newBot() {
    const used = new Set(this.seats.map(s => s.char)), ch = pick(CHARS.filter(c => !used.has(c))) ?? pick(CHARS);
    return { token: id(), pid: id().slice(0, 8), name: BOTS[ch], char: ch, bot: true, score: 0, hand: [], bid: null, tricks: 0, voids: 0 };
  }
  // En ny spelare: egen gammal plats → ledig plats → ta över en bot → ny stol nästa omgång
  join(ws, { name, char, token }) {
    this.touch(); let p = [...this.seats, ...this.waiting].find(s => s.token === token && !s.kicked);
    if (p) { if (p.ws && p.ws !== ws) { p.ws.room = null; p.ws.close(4001, 'annan flik'); } p.ws = ws; p.bot = false; p.name = name; if (this.phase === 'lobby') p.char = char; clearTimeout(p.grace); }
    else {
      p = { token: id(), pid: id().slice(0, 8), name, char, bot: false, ws, score: 0, hand: [], bid: null, tricks: 0, voids: 0 };
      const bot = this.seats.findIndex(s => s.bot);
      if (this.phase === 'lobby') { if (this.seats.length >= MAX_SEATS) return null; this.seats.push(p); this.size = Math.max(this.size, this.seats.length); }
      else if (bot >= 0) { const b = this.seats[bot]; const { score, hand, bid, tricks, voids } = b; Object.assign(p, { score, hand, bid, tricks, voids, took: b.name }); this.seats[bot] = p; }
      else if (this.seats.length + this.waiting.length < MAX_SEATS) { p.score = Math.min(...this.seats.map(s => s.score)); this.waiting.push(p); }
      else return null;
    }
    if (!this.host || !this.humanById(this.host)) this.host = p.pid;
    ws.room = this; ws.player = p; this.send(p, { t: 'you', token: p.token, pid: p.pid, code: this.code });
    this.push({ k: 'join', name: p.name, took: p.took }); p.took = null;
    const i = this.seats.indexOf(p); if (i >= 0 && i === this.turn && ['bid', 'trump', 'play'].includes(this.phase)) this.askTurn();
    return p;
  }
  humanById(pid) { return [...this.seats, ...this.waiting].find(s => s.pid === pid && !s.bot && s.ws); }
  leave(p, forGood) {
    p.ws = null; this.touch();
    const w = this.waiting.indexOf(p); if (w >= 0) this.waiting.splice(w, 1);
    else if (this.phase === 'lobby') { const go = () => { const i = this.seats.indexOf(p); if (i >= 0 && !p.ws) { this.seats.splice(i, 1); this.fixHost(); this.push(); } }; if (forGood) go(); else p.grace = setTimeout(go, T(20000)); }
    else if (forGood) this.toBot(p); else p.grace = setTimeout(() => { if (!p.ws) this.toBot(p); }, T(25000));
    this.fixHost(); this.push({ k: 'leave', name: p.name });
    if (!this.humans().length && !this.waiting.some(x => x.ws)) this.later('empty', T(forGood && this.solo ? 1000 : 10 * 60000), () => { if (!this.humans().length) { this.stop(); this.onEmpty(this); } });
  }
  toBot(p) { const i = this.seats.indexOf(p); if (i < 0) return; p.bot = true; if (i === this.turn && ['bid', 'trump', 'play'].includes(this.phase)) this.askTurn(); else this.push(); this.fixHost(); }
  fixHost() { if (!this.humanById(this.host)) this.host = this.humans()[0]?.pid ?? null; }

  start(pid) {
    if (pid !== this.host || !['lobby', 'end'].includes(this.phase)) return;
    this.seats = this.seats.filter(s => s.bot || s.ws); this.takeWaiting();
    while (this.seats.length < this.size) this.seats.push(this.newBot());
    while (this.seats.length > this.size) { const i = this.seats.findLastIndex(s => s.bot); if (i < 0) break; this.seats.splice(i, 1); }
    this.size = this.seats.length;
    for (const s of this.seats) s.score = 0;
    this.history = []; this.round = -1; this.dealer = Math.floor(Math.random() * this.seats.length); this.nextRound();
  }
  takeWaiting() { for (const w of this.waiting) if (this.seats.length < MAX_SEATS) this.seats.push(w); this.waiting = []; }
  config(pid, { size, level, trump }) {
    if (pid !== this.host || this.phase !== 'lobby') return;
    if (size) this.size = Math.min(MAX_SEATS, Math.max(2, this.seats.length, size | 0));
    if (['easy', 'normal', 'hard'].includes(level)) this.level = level; if (typeof trump === 'boolean') this.trumpOn = trump; this.push();
  }
  nextRound() {
    this.stop(); this.round++;
    if (this.round >= ROUNDS.length) { this.phase = 'end'; this.turn = null; return this.push({ k: 'end' }); }
    const before = this.seats.length; this.takeWaiting(); this.size = this.seats.length;
    if (this.seats.length !== before) for (const h of this.history) while (h.length < this.seats.length) h.push(null);
    const n = this.seats.length; this.cards = ROUNDS[this.round]; if (this.round) this.dealer = (this.dealer + 1) % n;
    const d = shuffle(makeDeck(n));
    this.seats.forEach((s, i) => { s.hand = sortHand(d.slice(i * this.cards, (i + 1) * this.cards)); s.bid = null; s.tricks = 0; s.voids = 0; s.ready = false; });
    this.trick = []; this.played = []; this.trump = null; this.phase = 'deal'; this.turn = null; this.leader = null; this.push({ k: 'deal' });
    this.later('go', T(1500 + this.cards * 130), () => { this.phase = 'bid'; this.turn = (this.dealer + 1) % n; this.askTurn(); });
  }
  view(me) {
    return { n: this.seats.length, me, hand: this.seats[me].hand, counts: this.seats.map(s => s.hand.length), bids: this.seats.map(s => s.bid), tricks: this.seats.map(s => s.tricks), voids: this.seats.map(s => s.voids), trick: this.trick, played: this.played, trump: this.trump, trumpOn: this.trumpOn, turn: this.phase === 'bid' ? (this.dealer + 1) % this.seats.length : me };
  }
  askTurn() {
    const s = this.seats[this.turn], me = this.turn; this.deadline = null; clearTimeout(this.timers.turn);
    const pace = Math.min(1, .35 + 3 / this.seats.length), auto = () => { const v = this.view(me); this.phase === 'trump' ? this.doTrump(me, botTrump(v, this.level)) : this.phase === 'bid' ? this.doBid(me, botBid(v, this.cards, this.forbidden(), this.level)) : this.doPlay(me, botPlay(v, this.level)); };
    if (s.bot) this.later('turn', T((this.phase !== 'play' ? 900 + Math.random() * 1100 : 800 + Math.random() * 900) * pace), auto);
    else if (!(this.solo)) { const ms = s.ws ? 60000 : 9000; this.deadline = Date.now() + ms; this.later('turn', T(ms), auto); }
    this.push();
  }
  forbidden() { return forbiddenBid(this.seats.map(s => s.bid), this.cards); }
  doBid(i, b) {
    if (this.phase !== 'bid' || i !== this.turn || !Number.isInteger(b) || b < 0 || b > this.cards || b === this.forbidden()) return;
    this.touch(); this.seats[i].bid = b; const n = this.seats.length; const ev = { k: 'bid', seat: i, bid: b };
    if (this.seats.every(s => s.bid != null)) {
      this.leader = firstLeader(this.seats.map(s => s.bid), this.dealer); this.turn = null; clearTimeout(this.timers.turn); this.phase = 'lead'; this.deadline = null; this.push(ev);
      if (this.trumpOn) this.later('go', T(1100), () => { this.phase = 'trump'; this.turn = this.leader; this.askTurn(); }); else this.lead(1700);
    } else { this.turn = (i + 1) % n; this.push(ev, true); this.askTurn(); }
  }
  lead(ms) { this.later('go', T(ms), () => { this.phase = 'play'; this.turn = this.leader; this.askTurn(); }); }
  doTrump(i, s) {
    if (this.phase !== 'trump' || i !== this.turn || ![0, 1, 2, 3].includes(s)) return;
    this.touch(); this.trump = s; this.turn = null; this.deadline = null; clearTimeout(this.timers.turn); this.phase = 'lead'; this.push({ k: 'trump', seat: i, suit: s }); this.lead(2000);
  }
  legal(i) { return legalCards(this.seats[i].hand, this.trick.length ? suit(this.trick[0].card) : null); }
  doPlay(i, c) {
    if (this.phase !== 'play' || i !== this.turn || !this.legal(i).includes(c)) return;
    this.touch(); const s = this.seats[i], n = this.seats.length;
    if (this.trick.length && suit(c) !== suit(this.trick[0].card)) s.voids |= 1 << suit(this.trick[0].card);
    s.hand.splice(s.hand.indexOf(c), 1); this.trick.push({ seat: i, card: c }); const ev = { k: 'play', seat: i, card: c };
    if (this.trick.length < n) { this.turn = (i + 1) % n; this.push(ev, true); return this.askTurn(); }
    const w = trickWinner(this.trick, this.trump); this.phase = 'trick'; this.turn = null; this.deadline = null; clearTimeout(this.timers.turn); this.push(ev);
    this.later('go', T(1500), () => {
      this.seats[w].tricks++; this.played.push(...this.trick.map(t => t.card)); this.trick = []; this.leader = w; this.push({ k: 'trick', seat: w });
      this.later('go', T(1000), () => { if (this.seats[0].hand.length) { this.phase = 'play'; this.turn = w; this.askTurn(); } else this.endRound(); });
    });
  }
  endRound() {
    const row = this.seats.map(s => { const p = points(s.bid, s.tricks); s.score += p; return { bid: s.bid, tricks: s.tricks, pts: p, total: s.score }; });
    this.history.push(row); this.phase = 'score'; this.push({ k: 'score' });
    this.later('go', T(this.solo ? 10 * 60000 : 20000), () => this.nextRound());
  }
  ready(p) { if (this.phase !== 'score' || this.seats.indexOf(p) < 0) return; p.ready = true; if (this.seats.every(s => s.bot || !s.ws || s.ready)) this.nextRound(); else this.push(); }
  toLobby(pid) { if (pid !== this.host || this.phase !== 'end') return; this.stop(); this.seats = this.seats.filter(s => !s.bot && s.ws); this.phase = 'lobby'; this.push(); }

  handle(p, m) {
    const i = this.seats.indexOf(p);
    switch (m.t) {
      case 'config': return this.config(p.pid, m);
      case 'start': return this.start(p.pid);
      case 'lobby': return this.toLobby(p.pid);
      case 'bid': return i >= 0 && this.doBid(i, m.bid);
      case 'trump': return i >= 0 && this.doTrump(i, m.suit);
      case 'play': return i >= 0 && this.doPlay(i, m.card);
      case 'ready': return this.ready(p);
      case 'say': { const now = Date.now(); if (now - (p.said || 0) < 500) return; p.said = now; const text = String(m.text || '').replace(/\s+/g, ' ').trim().slice(0, 140); if (text) for (const q of [...this.seats, ...this.waiting]) this.send(q, { t: 'say', pid: p.pid, name: p.name, text }); return; }
      case 'leave': { const ws = p.ws; if (ws) ws.room = null; return this.leave(p, true); }
    }
  }
  send(p, o) { if (p.ws?.readyState === 1) p.ws.send(JSON.stringify(o)); }
  push(ev, partial) {
    this.seq++; const base = {
      t: 'state', seq: this.seq, ev: ev ?? null, code: this.code, solo: this.solo, phase: this.phase, host: this.host, size: this.size, level: this.level, trumpOn: this.trumpOn, trump: this.trump, round: this.round ?? 0, rounds: ROUNDS, cards: this.cards,
      dealer: this.dealer, turn: partial ? null : this.turn, leader: this.leader, trick: this.trick ?? [], left: this.deadline ? this.deadline - Date.now() : null, history: this.history,
      seats: this.seats.map(s => ({ pid: s.pid, name: s.name, char: s.char, bot: s.bot, on: !!s.ws || s.bot, bid: s.bid, tricks: s.tricks, score: s.score, count: s.hand.length, ready: !!s.ready })),
      waiting: this.waiting.map(s => s.name)
    };
    for (const p of [...this.seats, ...this.waiting]) if (p.ws) {
      const i = this.seats.indexOf(p), mine = i >= 0 && i === this.turn && !partial;
      this.send(p, { ...base, me: i, hand: i >= 0 ? p.hand : [], legal: mine && this.phase === 'play' ? this.legal(i) : [], forbidden: mine && this.phase === 'bid' ? this.forbidden() : null });
    }
  }
}
