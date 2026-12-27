import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'; import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'; import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { buildWorld, TOP } from './world.js'; import { Person, buildClips } from './person.js'; import { initCards, makeCard, setFace, fanLayout, dim } from './cards.js';
const ease = t => 1 - Math.pow(1 - t, 3), clamp = T.MathUtils.clamp, V = (x, y, z) => new T.Vector3(x, y, z);
// Platserna runt det fyrkantiga bordet sett från min stol: vänster, mittemot, höger (medurs)
const SIDES = [[0, 0, 0], [0, 1, 0], [1, 0, 1], [1, 1, 1], [1, 2, 1], [2, 1, 2], [2, 2, 2], [2, 3, 2], [3, 2, 3], [3, 3, 3], [3, 4, 3]];
export function layout(others) {
  const [l, t, r] = SIDES[others], k = Math.max(l, t, 1), h = k === 1 ? .62 : k === 2 ? .76 : k === 3 ? 1.04 : 1.32, d = h + .21, s = [];
  const spread = (i, n) => n === 1 ? -.12 : (i - (n - 1) / 2) * (n === 2 ? .7 : .66) - .1;
  for (let i = 0; i < l; i++) s.push({ x: -d, z: -spread(i, l) - (l === 1 ? .34 : .2), ry: Math.PI / 2 });
  for (let i = 0; i < t; i++) s.push({ x: (i - (t - 1) / 2) * (t === 2 ? .74 : .66), z: -d, ry: 0 });
  for (let i = 0; i < r; i++) s.push({ x: d, z: spread(i, r) - (r === 1 ? .1 : 0), ry: -Math.PI / 2 });
  return { h, me: { x: 0, z: d, ry: Math.PI }, seats: s };
}
export class TableScene {
  constructor(canvas, on) {
    this.on = on; const mobile = matchMedia('(pointer:coarse)').matches; this.hi = !mobile;
    const r = this.r = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); r.toneMapping = T.ACESFilmicToneMapping; r.toneMappingExposure = 1.06; r.localClippingEnabled = true; r.shadowMap.enabled = true; r.shadowMap.type = T.PCFSoftShadowMap; this.maxPR = Math.min(devicePixelRatio, mobile ? 1.6 : 2); r.setPixelRatio(this.maxPR);
    this.scene = new T.Scene(); this.scene.background = new T.Color(0x0c1212); this.cam = new T.PerspectiveCamera(58, 1, .04, 20); this.scene.add(this.cam);
    this.people = new Map(); this.src = {}; this.tw = []; this.trick = new Map(); this.piles = []; this.hand = []; this.yaw = 0; this.pitch = 0; this.dragYaw = 0; this.dragPitch = 0; this.t = 0; this.ray = new T.Raycaster(); this.mouse = new T.Vector2(9, 9); this.legal = new Set(); this.lastDrag = -9; this.mode = 'menu'; this.camPos = V(0, 1.5, 2); this.fps = [];
    this.input(canvas); addEventListener('resize', () => this.resize()); this.resize();
  }
  async load(progress) {
    const man = new T.LoadingManager(); man.onProgress = (_, a, b) => progress?.(a / b); const L = new T.TextureLoader(man); this.gl = new GLTFLoader(man).setMeshoptDecoder(MeshoptDecoder);
    const [cards, env, anim] = await Promise.all([L.loadAsync('/assets/cards.webp'), new HDRLoader(man).loadAsync('/assets/ljus.hdr'), fetch('/assets/anim.json').then(r => r.json()), document.fonts.load('700 40px Bricolage')]);
    env.mapping = T.EquirectangularReflectionMapping; const pm = new T.PMREMGenerator(this.r); this.scene.environment = pm.fromEquirectangular(env).texture; this.scene.environmentIntensity = 1.5; pm.dispose(); env.dispose();
    buildClips(anim); initCards(cards); this.w = await buildWorld(this.scene, L, this.gl, this.hi); this.w.setTable(.62);
    this.puck = new T.Mesh(new T.CylinderGeometry(.024, .024, .006, 40), [this.w.M.brass, this.puckTop(), this.w.M.brass]); this.puck.castShadow = true; this.puck.visible = false; this.scene.add(this.puck);
    this.handG = new T.Group(); this.scene.add(this.handG);
  }
  puckTop() { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); x.fillStyle = '#d2a656'; x.fillRect(0, 0, 128, 128); x.strokeStyle = x.fillStyle = '#3b2508'; x.lineWidth = 4; x.beginPath(); x.arc(64, 64, 54, 0, 7); x.stroke(); x.font = '700 38px Bricolage, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('GIV', 64, 68); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return new T.MeshStandardMaterial({ map: t, metalness: .55, roughness: .4 }); }
  model(ch) {
    return this.src[ch] ??= this.gl.loadAsync(`/assets/${ch}.glb`).then(g => {
      const hair = []; g.scene.traverse(o => {
        if (!o.isMesh) return; o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; const m = o.material; m.envMapIntensity = 1; for (const k of ['map', 'normalMap']) if (m[k]) m[k].anisotropy = this.hi ? 8 : 4;
        if (m.name === 'opacity') { m.transparent = false; m.alphaTest = .5; m.side = T.DoubleSide; m.roughness = .62; hair.push(o); }
        if (m.name === 'head') { m.normalScale.setScalar(1.1); // huden släpper igenom lite varmt ljus
          m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
            { float e = pow(1. - saturate(dot(normal, normalize(vViewPosition))), 2.5); float lum = dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(.4)); reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(.05, .02, .012) * (1. + 1.6 * e) + diffuseColor.rgb * vec3(.20, .06, .03) * lum * (1. - lum) * .6; }`); }; }
        if (m.name === 'body') m.normalScale.setScalar(1.15);
      });
      // håret ritas två gånger: en tät kärna och mjuka toppar ovanpå
      for (const o of hair) { const f = o.clone(); f.material = o.material.clone(); Object.assign(f.material, { name: 'opacity', transparent: true, depthWrite: false, alphaTest: .03 }); f.castShadow = false; f.renderOrder = 1; if (o.isSkinnedMesh) f.bind(o.skeleton, o.bindMatrix); o.parent.add(f); } return g.scene;
    });
  }
  resize() { const w = innerWidth, h = innerHeight; this.r.setSize(w, h, false); this.cam.aspect = w / h; const a = w / h; this.cam.fov = a > 1.5 ? 60 : a > 1 ? 66 : a > .7 ? 72 : 80; this.cam.updateProjectionMatrix(); this.portrait = a < 1; }
  input(c) {
    let d = null; const set = e => this.mouse.set(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2);
    c.addEventListener('pointerdown', e => { set(e); d = { x: e.clientX, y: e.clientY, yaw: this.dragYaw, pitch: this.dragPitch, moved: false, touch: e.pointerType !== 'mouse' }; c.setPointerCapture(e.pointerId); });
    c.addEventListener('pointermove', e => { set(e); if (!d) return; const dx = e.clientX - d.x, dy = e.clientY - d.y; if (Math.hypot(dx, dy) > 9) d.moved = true; if (d.moved && this.mode === 'play') { this.dragYaw = clamp(d.yaw + dx * .0032, -1.25, 1.25); this.dragPitch = clamp(d.pitch + dy * .0022, -.35, .4); this.lastDrag = this.t; } });
    const up = e => { set(e); if (d && !d.moved && e.type === 'pointerup') this.click(d.touch); if (d?.touch) this.mouse.set(9, 9); d = null; }; c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up); c.addEventListener('pointerleave', () => { if (!d) this.mouse.set(9, 9); });
  }
  pick() { if (this.mouse.x > 2 || !this.hand.length) return null; this.ray.setFromCamera(this.mouse, this.cam); const h = this.ray.intersectObjects(this.hand.map(c => c.hit), false); return h.length ? h.reduce((a, b) => b.object.userData.i > a.object.userData.i ? b : a).object.userData.c : null; }
  click(touch) {
    const c = this.pick(); if (!c) { this.sel = null; return; } if (!this.legal.has(c.id)) { if (this.legal.size) this.on.illegal(c.id); else this.on.pre(c.id); return; }
    if (touch && this.sel !== c.id) { this.sel = c.id; return; } this.sel = null; this.legal = new Set(); this.on.play(c.id);
  }
  // ---- animationer
  tween(dur, fn, done, delay = 0) { this.tw.push({ t: -delay, d: dur, fn, done }); }
  fly(m, to, rot, dur, { arc = .12, scale = 1, delay = 0, done } = {}) { let p, q, s; const e = new T.Quaternion().setFromEuler(new T.Euler(...rot)); this.tween(dur, k => { if (!p) { p = m.position.clone(); q = m.quaternion.clone(); s = m.scale.x; m.visible = true; } const a = ease(k); m.position.lerpVectors(p, to, a); m.position.y += Math.sin(a * Math.PI) * arc; m.quaternion.slerpQuaternions(q, e, a); m.scale.setScalar(s + (scale - s) * a); }, done, delay); }
  // ---- tillstånd
  slotOf(i) { const S = this.S; if (S.me < 0) return this.L.seats[(i + (S.seats.length - 0)) % S.seats.length]; const d = (i - S.me + S.seats.length) % S.seats.length; return d === 0 ? this.L.me : this.L.seats[d - 1]; }
  async sync(S) {
    const prev = this.S; this.S = S; const others = S.me < 0 ? S.seats.length : S.seats.length - 1; this.L = layout(Math.max(1, others)); this.w.setTable(this.L.h);
    this.syncPeople(S); const ev = S.ev?.k, fresh = !prev || prev.code !== S.code;
    if (S.phase === 'lobby' || S.phase === 'end' || S.phase === 'score') { this.clearTrick(); if (S.phase !== 'score') this.clearPiles(); }
    if (ev === 'deal') { this.clearTrick(); this.clearPiles(); this.setHand(S.hand, true); this.deal(S); } else if (!this.dealing || S.phase !== 'deal') { this.dealing = false; this.setHand(S.hand, false); S.seats.forEach((s, i) => { const p = this.people.get(s.pid); if (p) p.count = s.count; }); }
    // kort i mitten
    for (const t of S.trick) if (!this.trick.has(t.seat)) this.putCard(t, ev === 'play' && S.ev.seat === t.seat);
    if (ev === 'trick') this.collect(S.ev.seat); else if (!S.trick.length) this.clearTrick();
    if (fresh || this.piles.length !== S.seats.reduce((a, s) => a + s.tricks, 0)) this.rebuildPiles(S, ev === 'trick' ? S.ev.seat : -1);
    if (ev === 'score') S.seats.forEach(s => { const p = this.people.get(s.pid)?.p; if (p && s.bid !== s.tricks && s.pid !== S.seats[S.me]?.pid) setTimeout(() => p.shrug(), 300 + Math.random() * 700); });
    const nd = S.dealer != null && S.phase !== 'lobby'; this.puck.visible = nd; if (nd) { const s = this.slotOf(S.dealer), f = this.dir(s), k = this.edge(s, .27); this.puck.position.set(k.x + f.z * .24, TOP + .0065, k.z - f.x * .24); this.puck.rotation.y = s.ry + Math.PI + Math.PI / 2; this.puck.rotation.y = 0; }
    this.legal = new Set(S.legal); if (!S.legal.length) this.sel = null;
  }
  dir(s) { return { x: Math.sin(s.ry), z: Math.cos(s.ry) }; }
  edge(s, inn) { const f = this.dir(s); return { x: s.x + f.x * (.21 + inn), z: s.z + f.z * (.21 + inn) }; }
  syncPeople(S) {
    const keep = new Set(); S.seats.forEach((s, i) => {
      keep.add(s.pid); let e = this.people.get(s.pid); const sl = this.slotOf(i), own = i === S.me && S.phase !== 'lobby';
      if (!e || e.char !== s.char || e.own !== own) { if (e) this.drop(s.pid); e = { char: s.char, own, count: s.count, shown: 0, g: new T.Group() }; e.chair = this.w.chair(); e.mug = this.w.drink(i); e.g.add(e.chair, e.mug); e.chair.visible = !own; this.scene.add(e.g); this.people.set(s.pid, e); this.model(s.char).then(src => { if (this.people.get(s.pid) !== e) return; const p = e.p = new Person(src, s.char); p.own = own; e.g.add(p.root); if (own) p.body.traverse(o => { if (!o.isMesh) return; if (o.material.name !== 'body') o.visible = false; else { o.material = o.material.clone(); o.material.clippingPlanes = [this.clip ??= new T.Plane(V(0, 0, -1), 1), new T.Plane(V(0, -1, 0), 1.0)]; } }); }); }
      e.i = i; e.slot = sl; e.g.position.set(sl.x, 0, sl.z); e.g.rotation.y = sl.ry; e.mug.position.set(.34, TOP - .0008, .43); e.mug.visible = !own && S.seats.length < 8;
    }); for (const k of [...this.people.keys()]) if (!keep.has(k)) this.drop(k);
  }
  drop(k) { const e = this.people.get(k); if (!e) return; this.scene.remove(e.g); this.people.delete(k); }
  fanCards(e) { // visa rätt antal kort i handen hos de andra
    if (!e.p || e.own) return; const n = e.count | 0; e.p.hold = n > 0 ? 1 : 0; if (e.shown === n) return; const f = e.p.fan; while (f.children.length > n) f.remove(f.children[f.children.length - 1]); while (f.children.length < n) f.add(makeCard(null)); f.children.forEach((m, i) => { const l = fanLayout(i, n, .13, 1.05); m.position.set(-l.x, l.y, -l.z); m.rotation.set(0, Math.PI, l.r); }); e.shown = n;
  }
  setHand(ids, dealing) {
    const old = new Map(this.hand.map(c => [c.id, c])); this.hand = ids.map((id, i) => { let c = old.get(id); if (c) old.delete(id); else { const m = makeCard(id); const hit = new T.Mesh(this.hitG ??= new T.PlaneGeometry(.0635, .0921 + .05).translate(0, -.012, 0), this.hitM ??= new T.MeshBasicMaterial({ visible: false })); m.add(hit); c = { id, m, hit, lift: 0, x: 0, y: -.25, z: 0, r: 0 }; hit.userData.c = c; this.handG.add(m); m.visible = !dealing; } c.i = i; c.hit.userData.i = i; return c; });
    for (const c of old.values()) if (!c.gone) this.handG.remove(c.m);
  }
  deal(S) {
    this.dealing = true; const n = S.seats.length, k = S.cards, gap = Math.min(.13, 1.15 / n / 1.0) / Math.max(1, n / 5), from = this.edge(this.slotOf(S.dealer), .22), tag = S.seq; this.dealTag = tag; S.seats.forEach(s => { const e = this.people.get(s.pid); if (e) e.count = 0; });
    const total = n * k, per = Math.min(.05, k * .125 / total); for (let c = 0; c < k; c++) for (let j = 0; j < n; j++) {
      const i = (S.dealer + 1 + j) % n, sl = this.slotOf(i), m = makeCard(null); m.visible = false; m.position.set(from.x, TOP + .03, from.z); m.rotation.set(Math.PI / 2, 0, Math.random() * 6); this.scene.add(m); const to = this.edge(sl, i === S.me ? .1 : .12);
      this.fly(m, V(to.x, i === S.me ? 1.0 : .92, to.z), [Math.PI / 2, 0, sl.ry], .34, { arc: .06, delay: .25 + (c * n + j) * per, done: () => { this.scene.remove(m); if (this.dealTag !== tag) return; const e = this.people.get(S.seats[i].pid); if (e && this.dealing) e.count++; if (i === S.me) { const h = this.hand[c]; if (h) h.m.visible = true; this.on.sound('deal'); } } });
    } setTimeout(() => { if (this.dealTag === tag) this.hand.forEach(c => c.m.visible = true); }, 3200);
  }
  spot(seat) { const n = this.S.seats.length, r = n <= 5 ? .205 : .17 + n * .02, N = this.S.me < 0 ? n + 1 : n, a = -(this.S.me < 0 ? seat + 1 : (seat - this.S.me + n) % n) * 2 * Math.PI / N; return V(Math.sin(a) * r * 1.12, TOP + .006 + this.trick.size * .0007, Math.cos(a) * r - (n <= 5 ? .17 : .13)); }
  putCard(t, anim) {
    const m = makeCard(t.card), to = this.spot(t.seat), rz = ((t.card * 37 + t.seat * 11) % 21 - 10) / 60, rot = [-Math.PI / 2, 0, rz], sc = this.S.seats.length <= 5 ? 2.35 : 2.1; m.userData.landed = !anim; this.trick.set(t.seat, m); this.scene.add(m);
    if (!anim) { m.position.copy(to); m.rotation.set(...rot); m.scale.setScalar(sc); return; }
    const e = this.people.get(this.S.seats[t.seat].pid); if (e?.own) { const c = this.hand.find(c => c.id === t.card) ?? this.lastOwn; if (c) { c.m.getWorldPosition(m.position); c.m.getWorldQuaternion(m.quaternion); m.scale.copy(c.m.getWorldScale(V())); } else m.position.set(0, 1.1, this.L.h); e.p?.play(to); this.fly(m, to, rot, .42, { arc: .05, scale: sc, done: () => { m.userData.landed = true; this.on.sound('card'); } }); }
    else { if (e?.p) { e.p.fan.getWorldPosition(m.position); e.p.fan.getWorldQuaternion(m.quaternion); m.quaternion.multiply(new T.Quaternion().setFromAxisAngle(V(0, 1, 0), Math.PI)); e.p.play(to); } else m.position.copy(this.edge(this.slotOf(t.seat), .1)).setY(1); m.visible = false; this.fly(m, to, rot, .4, { arc: .06, delay: .26, scale: sc, done: () => { m.userData.landed = true; this.on.sound('card'); } }); }
  }
  pilePos(seat, k) { const s = this.slotOf(seat), own = seat === this.S.me, b = this.edge(s, own ? .3 : .17), f = this.dir(s), side = own ? -.4 : -.2; return { p: V(b.x + f.z * -side - 0 + f.x * 0, TOP + .0055 + k * .0022, b.z - f.x * -side), r: [Math.PI / 2, 0, s.ry + (k % 2 ? Math.PI / 2 : 0) + ((k * 7) % 5 - 2) * .03] }; }
  collect(w) { const { p, r } = this.pilePos(w, this.S.seats[w].tricks - 1); const c = [...this.trick.values()]; this.trick.clear(); c.forEach((m, i) => this.fly(m, p, r, .5, { arc: .04, scale: .8, delay: i * .02, done: () => { this.scene.remove(m); if (!i) { this.on.sound('trick'); this.rebuildPiles(this.S, -1); } } })); }
  rebuildPiles(S, skip) { this.clearPiles(); S.seats.forEach((s, i) => { for (let k = 0; k < s.tricks - (i === skip ? 1 : 0); k++) { const m = makeCard(null), { p, r } = this.pilePos(i, k); m.position.copy(p); m.rotation.set(...r); m.scale.set(.8, .8, 4); this.scene.add(m); this.piles.push(m); } }); }
  clearTrick() { for (const m of this.trick.values()) this.scene.remove(m); this.trick.clear(); }
  clearPiles() { for (const m of this.piles) this.scene.remove(m); this.piles = []; }
  headPos(i) { const s = this.slotOf(i), e = this.people.get(this.S.seats[i]?.pid), v = V(s.x, 1.3, s.z); if (e?.p && !e.own) { e.p.b.Head.getWorldPosition(v); v.y += .08; } return v; }
  // ---- varje bildruta
  frame(dt) {
    this.t += dt; const S = this.S; this.w.update(this.t, dt); for (const w of [...this.tw]) { w.t += dt; if (w.t < 0) continue; const k = Math.min(1, w.t / w.d); w.fn(k); if (k >= 1) { this.tw.splice(this.tw.indexOf(w), 1); w.done?.(); } }
    if (!S || S.phase === 'lobby' || S.phase === 'end') this.gaze = null; else if (S.phase === 'deal') this.gaze = S.dealer; else if (S.turn != null) this.gaze = S.turn;
    if (S) for (const e of this.people.values()) {
      this.fanCards(e); if (!e.p) continue; const act = S.phase === 'lobby' || this.mode === 'menu' ? null : S.turn; const own = e.i === act; e.glance = (e.glance ?? 0) - dt; if (e.glance < 0) { e.glance = 2 + Math.random() * 4; e.gk = Math.random(); }
      // alla tittar på den som ska lägga; mellan dragen ligger blicken kvar på den som nyss lade
      if (own) e.p.look.copy(e.p.fan.getWorldPosition(V()));
      else if (this.gaze != null && this.gaze < S.seats.length && this.gaze !== e.i) e.p.look.copy(this.gaze === S.me ? this.camPos : this.headPos(this.gaze));
      else if (this.gaze === e.i) e.p.look.set(0, TOP, 0);
      else { const n = S.seats.length, o = Math.floor(e.gk * 97) % n; e.p.look.copy(o === e.i ? V(0, 1, 0) : o === S.me ? this.camPos : this.headPos(o)); }
    }
    this.camera(dt); if (S && S.me >= 0) this.ownHand(dt); for (const e of this.people.values()) e.p?.update(Math.min(dt, .1)); this.r.render(this.scene, this.cam);
  }
  camera(dt) {
    const c = this.cam, S = this.S, k = 1 - Math.exp(-3.2 * dt); if (!this.L) return;
    if (this.mode === 'menu') { const a = Math.sin(this.t * .07) * .32 + .28; const R = this.L.h + 1.12; c.position.set(Math.sin(a) * R, 1.5 + Math.sin(this.t * .1) * .05, Math.cos(a) * R); c.lookAt(this.portrait ? 0 : -.42 * Math.cos(a), this.portrait ? .72 : 1.0, 0); this.camPos.copy(c.position); return; }
    const spec = S.me < 0, z = this.L.me.z; this.camPos.set(0, spec ? 1.75 : 1.5 + (this.portrait ? .1 : 0), spec ? z + .55 : z + .13); if (this.clip) this.clip.constant = z - .3;
    if (this.t - this.lastDrag > 3.5) { const q = 1 - Math.exp(-1.6 * dt); this.dragYaw -= this.dragYaw * q; this.dragPitch -= this.dragPitch * q; }
    let ty = 0; if (S.turn != null && S.turn !== S.me && ['bid', 'play'].includes(S.phase) && !S.trick.length | 0 || this.portrait && S.turn != null && S.turn !== S.me) { const s = this.slotOf(S.turn); ty = clamp(-Math.atan2(s.x, this.camPos.z - s.z) * (this.portrait ? .75 : .4), -.75, .75); }
    this.yaw += (ty - this.yaw) * k * .7; c.position.lerp(this.camPos.clone().setY(this.camPos.y + Math.sin(this.t * 1.1) * .0025), this.snap ? 1 : k * 1.3); this.snap = false;
    const mx = this.mouse.x < 2 && this.hi ? this.mouse.x : 0; this.px = (this.px ?? 0) + (mx * -.05 - (this.px ?? 0)) * k; c.rotation.set((spec ? -.42 : this.portrait ? -.42 : -.43) + this.dragPitch, this.yaw + this.dragYaw + this.px, 0, 'YXZ'); c.updateMatrixWorld();
  }
  ownHand(dt) {
    const S = this.S, e = this.people.get(S.seats[S.me].pid), n = this.hand.length, c = this.cam; const vh = 2 * Math.tan(c.fov * Math.PI / 360), D = .5, vw = vh * c.aspect;
    // fläkten följer blicken så att korten alltid går att läsa
    const small = innerHeight < 520, sc = Math.min((this.portrait ? .2 : small ? .31 : .265) * vh * D / .0921, vw * D * .92 / (.0635 + (n - 1) * .034)); const tgt = V(0, -vh * D * .5 + .0921 * sc * (this.portrait ? .78 : small ? .33 : .42), -D).applyMatrix4(c.matrixWorld); this.handG.position.copy(tgt); this.handG.quaternion.copy(c.quaternion).multiply(new T.Quaternion().setFromAxisAngle(V(1, 0, 0), -.16)); this.handG.scale.setScalar(sc); this.handG.updateMatrixWorld(true);
    const hov = this.pick(); this.hov = hov?.id ?? null; const mine = this.legal.size > 0; this.r.domElement.style.cursor = hov && (this.legal.has(hov.id) || !mine && this.canPre) ? 'pointer' : 'grab'; const wide = this.portrait ? .03 : .036, k = 1 - Math.exp(-14 * dt);
    this.hand.forEach((o, i) => { const u = i - (n - 1) / 2, ok = !mine || this.legal.has(o.id), up = (o.id === this.sel || (o === hov && (!mine || ok))) ? .026 : this.pre?.includes(o.id) ? .020 : mine && ok ? .008 : 0; const st = Math.min(wide, (vw * D * .92 / sc - .0635) / Math.max(1, n - 1)); const x = u * st, y = -u * u * .0011 + up, r = -u * .035; o.x += (x - o.x) * k; o.y += (y - o.y) * k; o.r += (r - o.r) * k; o.m.position.set(o.x, o.y, i * .0012); o.m.rotation.z = o.r; dim(o.m, mine && !ok); if (o.id === (S.trick.find(t => t.seat === S.me)?.card)) o.m.visible = false; }); if (hov) this.lastOwn = hov;
    if (e?.p) { const p = e.p; p.hold = n ? 1 : 0; p.look.set(0, 1, 0); if (n) { const L = p.root; L.updateWorldMatrix(true, false); const g = V(.03, -.05, -.02).applyMatrix4(this.handG.matrixWorld); L.worldToLocal(g); p.fan.position.copy(g); const q = this.handG.quaternion.clone().multiply(new T.Quaternion().setFromAxisAngle(V(0, 1, 0), Math.PI)); p.fan.quaternion.copy(L.getWorldQuaternion(new T.Quaternion()).invert().multiply(q)); } }
  }
  preMarks() { return (this.pre ?? []).map((id, i) => { const c = this.hand.find(o => o.id === id); if (!c || !c.m.visible) return null; const v = c.m.localToWorld(V(-.0165, .049, 0)).project(this.cam); return { id, n: i + 1, x: v.x, y: v.y }; }).filter(Boolean); }
  marks() { // var skyltarna för korten på bordet ska sitta
    const o = []; for (const [seat, m] of this.trick) { if (!m.userData.landed) continue; const v = m.position.clone(); v.z -= .0921 * m.scale.x * .5; v.project(this.cam); o.push({ seat, card: m.userData.card, x: v.x, y: v.y }); } return o;
  }
  tags() { const S = this.S, o = []; if (!S || !this.L) return o; S.seats.forEach((s, i) => { if (i === S.me) return; const v = this.headPos(i); v.y += .19; v.project(this.cam); const behind = v.z > 1; o.push({ i, x: behind ? (v.x > 0 ? -1.2 : 1.2) : v.x, y: v.y }); }); return o; }
  quality(dt) { this.fps.push(dt); if (this.fps.length < 50) return; const a = this.fps.sort((x, y) => x - y)[25]; this.fps = []; const p = this.r.getPixelRatio(); if (a > 1 / 28 && p > .8) this.r.setPixelRatio(Math.max(.8, p * .82)), this.resize(); else if (a < 1 / 57 && p < this.maxPR && (this.ups = (this.ups ?? 0) + 1) < 3) this.r.setPixelRatio(Math.min(this.maxPR, p * 1.1)), this.resize(); }
}
