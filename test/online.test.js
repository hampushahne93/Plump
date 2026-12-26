// Spelar ett helt parti över nätet med tre personer, varav en hoppar in mitt i och en tappar kontakten.
import assert from 'assert'; import { spawn } from 'child_process'; import WebSocket from 'ws';
const srv = spawn('node', ['server/index.js'], { env: { ...process.env, PORT: 3999, FAST: 60 }, stdio: 'inherit' }); await new Promise(r => setTimeout(r, 600));
const mk = name => new Promise(res => { const ws = new WebSocket('ws://localhost:3999/ws'), c = { name, ws, S: null, n: 0 };
  c.send = o => ws.send(JSON.stringify(o)); ws.on('open', () => res(c));
  ws.on('message', d => { const m = JSON.parse(d); if (m.t === 'you') Object.assign(c, { token: m.token, code: m.code, pid: m.pid }); if (m.t === 'error') c.err = m; if (m.t !== 'state') return; c.S = m; c.n++;
    if (m.me >= 0) { assert.equal(m.hand.length, m.seats[m.me].count); if (!c.idle && m.turn === m.me) { if (m.phase === 'bid') { let b = 1; if (b === m.forbidden) b = 2; c.send({ t: 'bid', bid: b }); } else if (m.phase === 'trump') { assert(m.trumpOn && m.trump === null && m.leader === m.me); c.chose = (c.chose || 0) + 1; c.send({ t: 'trump', suit: 9 }); c.send({ t: 'trump', suit: 2 }); } else if (m.phase === 'play') { assert.equal(m.trump != null, m.trumpOn); assert(m.legal.length); c.send({ t: 'play', card: m.legal[0] }); } } if (m.phase === 'score') c.send({ t: 'ready' }); } }); });
const until = async (f, ms = 30000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw Error('timeout ' + f); await new Promise(r => setTimeout(r, 5)); } };
try {
  const a = await mk('Hampus'); a.send({ t: 'create', name: 'Hampus', char: 'm1', size: 4, level: 'normal' }); await until(() => a.S);
  const b = await mk('Kalle'); b.send({ t: 'join', name: 'Kalle', char: 'm3', code: a.code.toLowerCase() }); await until(() => a.S.seats.length === 2);
  const x = await mk('Fel'); x.send({ t: 'join', name: 'x', code: 'NOPE1' }); await until(() => x.err); x.ws.close();
  b.send({ t: 'start' }); await new Promise(r => setTimeout(r, 50)); assert.equal(a.S.phase, 'lobby', 'bara värden startar');
  a.send({ t: 'config', trump: process.argv[2] === 'trumf' }); a.send({ t: 'start' }); await until(() => a.S.round === 2 && a.S.phase === 'play');
  const e = await mk('Lisa'); e.send({ t: 'join', name: 'Lisa', char: 'f1', code: a.code }); await until(() => e.S); assert(e.S.me >= 0, 'tog över en bot'); assert.equal(e.S.seats.length, 4); console.log('Lisa hoppade in i omgång', e.S.round + 1, 'med', e.S.seats[e.S.me].score, 'poäng');
  const f = await mk('Olle'); f.send({ t: 'join', name: 'Olle', char: 'm4', code: a.code }); await until(() => f.S?.me >= 0);
  const g = await mk('Pia'); g.send({ t: 'join', name: 'Pia', char: 'f4', code: a.code }); await until(() => g.S); assert.equal(g.S.me, -1); await until(() => g.S.me >= 0); assert.equal(g.S.seats.length, 5); console.log('Pia fick ny stol från omgång', g.S.round + 1);
  const h = await mk('Ulf'); h.send({ t: 'join', name: 'Ulf', char: 'm2', code: a.code }); await until(() => h.S?.me >= 0); assert.equal(h.S.seats.length, 6);
  b.ws.close(); await until(() => a.S.seats[1].bot); const b2 = await mk('Kalle'); b2.send({ t: 'join', name: 'Kalle', char: 'm3', code: a.code, token: b.token }); await until(() => b2.S); assert.equal(b2.S.me, 1, 'fick tillbaka sin plats');
  await until(() => a.S.phase === 'end', 60000); const s = a.S; assert.equal(s.history.length, 12);
  s.history.forEach((r, i) => { const v = r.filter(Boolean); assert.equal(v.reduce((q, z) => q + z.tricks, 0), s.rounds[i]); assert.notEqual(v.reduce((q, z) => q + z.bid, 0), s.rounds[i]); });
  console.log('helt parti klart:', s.seats.map(z => z.name + ' ' + z.score).join(', '));
  a.send({ t: 'start' }); await until(() => a.S.round === 0 && a.S.phase !== 'end'); assert(a.S.seats.every(z => z.score === 0)); console.log('nytt parti ok');
} finally { srv.kill(); } process.exit(0);
