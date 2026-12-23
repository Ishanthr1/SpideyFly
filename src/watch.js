import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {surface} from './look.js'
import {clamp, damp, sat, TAU, lerp, smoothstep, wrap} from './util.js'
import {WATER} from './plan.js'

// Magpie watch. Salvage drones are stealing the post. Hook onto one and you
// arrive boots first, then bounce up with your pulls refilled, so a good round
// never touches the ground. Six waves, then their airship.
const V = T.Vector3, UP = new V(0, 1, 0)
const paintAll = (g, color, glow = 0) => { g = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k); const c = new T.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 4); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b, glow], i * 4); g.setAttribute('aTone', new T.BufferAttribute(a, 4)); return g }
const lathe = (p, n = 18) => new T.LatheGeometry(p.map(q => new T.Vector2(...q)), n)
const skin = name => { const uHot = {value: 0}, k = surface({roughness: .42, metalness: .15}, {name, uniforms: {uHot}, vertexHead: 'attribute vec4 aTone;varying vec4 vTone;', vertex: 'vTone=aTone;', head: 'varying vec4 vTone;uniform float uHot;',
  color: 'diffuseColor.rgb=vTone.rgb;', emissive: 'totalEmissiveRadiance+=vTone.rgb*vTone.a*(1.2+uHot*7.)+vec3(1.,.8,.6)*max(0.,uHot-1.)*2.;', last: 'outgoingLight+=uHaze*pow(1.-max(0.,dot(normal,normalize(vViewPosition))),3.)*.35;'})
  k.userData.hot = uHot; return k }

export const KINDS = {
  pie: {hp: 1, size: 1.3, speed: 15, body: 0x15171d, belly: 0xf2efe6, eye: 0xff3322, points: 1},
  jay: {hp: 2, size: 1.5, speed: 21, body: 0x1b4aa0, belly: 0xe9dcc4, eye: 0xffb52e, points: 1.4},
  crow: {hp: 4, size: 2.1, speed: 12, body: 0x23252c, belly: 0x5d5f68, eye: 0xc04dff, points: 2}
}
function birdGeometry(k) {
  const list = [], add = (g, c, glow) => list.push(paintAll(g, c, glow))
  add(lathe([[0, -1.0], [.18, -.92], [.36, -.55], [.42, -.05], [.36, .42], [.16, .86], [0, .98]]).rotateX(Math.PI / 2).scale(1, .86, 1), k.body)
  add(lathe([[0, -.7], [.24, -.5], [.35, -.02], [.27, .4], [0, .66]]).rotateX(Math.PI / 2).scale(1, .8, 1).translate(0, -.09, -.02), k.belly)
  add(new T.ConeGeometry(.15, .62, 4).rotateX(-Math.PI / 2).translate(0, -.03, -1.16), 0x0d0e12)
  add(new T.SphereGeometry(.13, 12, 8).translate(.20, .13, -.72), k.eye, 1); add(new T.SphereGeometry(.13, 12, 8).translate(-.20, .13, -.72), k.eye, 1)
  for (const [x, w, l] of [[0, .13, 1.5], [.13, .11, 1.15], [-.13, .11, 1.15]]) add(new T.BoxGeometry(w, .035, l).translate(x, .06, .9 + l / 2), x ? 0x20304a : 0x142338)
  for (const s of [-1, 1]) { add(new T.TorusGeometry(.50, .07, 8, 26).rotateX(Math.PI / 2).translate(s * .98, .10, .02), k.belly); add(new T.BoxGeometry(.5, .07, .28).translate(s * .5, .10, .02), k.body); add(new T.CylinderGeometry(.09, .09, .2, 10).translate(s * .98, .10, .02), 0x3a3d45)
    add(new T.BoxGeometry(.05, .42, .05).translate(s * .17, -.46, .1), 0x4b4e57) }
  add(new T.BoxGeometry(.56, .36, .5).translate(0, -.80, .1), 0xc58b4a); add(new T.BoxGeometry(.58, .06, .12).translate(0, -.72, .1), 0xd8232a)
  return mergeGeometries(list)
}

export function makeWatch(ctx) {
  const {scene, fx, sound, body, solids} = ctx
  const looks = Object.fromEntries(Object.entries(KINDS).map(([id, k]) => [id, birdGeometry(k)])), blade = paintAll(new T.BoxGeometry(.9, .018, .07), 0x9a9da6)
  const birds = [], bolts = [], drops = []
  const boltMesh = new T.InstancedMesh(new T.SphereGeometry(.24, 10, 8), surface({color: 0x331008}, {name: 'bolt', emissive: 'totalEmissiveRadiance+=vec3(3.4,.75,.2);'}), 40); boltMesh.frustumCulled = false; scene.add(boltMesh)
  const m = new T.Matrix4(), a = new V(), b = new V(), c = new V(), q = new T.Quaternion(), e = new T.Euler()
  let on = false, wave = 0, rest = 0, health = 5, hurtTime = 0, kills = 0, time = 0, boss = null, over = false, chain = 0
  const MAX = 5

  function spawn(kind, at) {
    const k = KINDS[kind], mesh = new T.Mesh(looks[kind], skin('bird')), rotors = [-1, 1].map(s => { const r = new T.Mesh(blade, mesh.material); r.position.set(s * .98, .12, .02); mesh.add(r); return r })
    mesh.castShadow = true; mesh.scale.setScalar(k.size); scene.add(mesh)
    const d = {kind, k, mesh, rotors, position: at.clone(), vel: new V(), off: false, radius: k.size * .9, hp: k.hp, a: Math.random() * TAU, r: 15 + Math.random() * 10, h: 4 + Math.random() * 8, turn: Math.random() < .5 ? -1 : 1, shoot: 1.6 + Math.random() * 2.6, wind: 0, lunge: 0, stun: 0, hot: 0, foe: true, yaw: 0, avoid: 0}
    mesh.position.copy(at); birds.push(d); return d
  }
  const WAVES = [['pie', 'pie', 'pie'], ['pie', 'pie', 'pie', 'pie', 'pie'], ['jay', 'jay', 'pie', 'pie', 'pie'], ['jay', 'jay', 'jay', 'pie', 'pie', 'pie', 'pie'], ['crow', 'jay', 'jay', 'pie', 'pie', 'pie'], ['crow', 'crow', 'jay', 'jay', 'jay', 'pie', 'pie', 'pie']]
  function next() {
    wave++; ctx.save.data.watch = Math.max(ctx.save.data.watch || 0, wave - 1); ctx.save.write()
    if (wave > WAVES.length) return launchBoss()
    ctx.banner(`Wave ${wave}`, wave === 1 ? 'Hook a Magpie with E or right mouse' : wave === 3 ? 'Jays charge. Hit them first' : wave === 5 ? 'Crows take four hits. Dive in for double' : '')
    for (const [i, kind] of WAVES[wave - 1].entries()) { const t = i / WAVES[wave - 1].length * TAU; spawn(kind, a.set(body.pos.x + Math.cos(t) * 48, Math.max(26, body.pos.y + 24 + i * 2), body.pos.z + Math.sin(t) * 48)) }
    sound.play.caw(0)
  }

  // ----------------------------------------------------------- airship
  const hullProfile = [[0, -31], [2.6, -30], [5.6, -25.5], [8.2, -17], [9.2, -6], [9.0, 6], [7.4, 17], [4.4, 26], [1.6, 30.4], [0, 31]]
  function launchBoss() {
    const list = [], add = (g, col, glow) => list.push(paintAll(g, col, glow))
    // Hull in black and white, like the birds it launches.
    const curve = new T.CatmullRomCurve3(hullProfile.map(([r, z]) => new V(r, z, 0))), hull = lathe(curve.getPoints(110).map(v => [Math.max(0, v.x), v.y]), 72).rotateX(Math.PI / 2), h2 = hull.toNonIndexed(); h2.deleteAttribute('uv')
    const n = h2.attributes.position.count, col = new Float32Array(n * 4), P = h2.attributes.position
    for (let i = 0; i < n; i += 3) { const y = (P.getY(i) + P.getY(i + 1) + P.getY(i + 2)) / 3, z = (P.getZ(i) + P.getZ(i + 1) + P.getZ(i + 2)) / 3, r = Math.hypot(P.getX(i), y) || 1, w = y / r < -.22 - .5 * smoothstep(z, 4, 18) - .4 * smoothstep(-z, 14, 25), rib = Math.abs(((z + 40) % 7.75) - 3.9) > 3.3; const v = w ? [.86, .84, .78] : rib ? [.035, .045, .07] : [.014, .017, .028]; for (let j = 0; j < 3; j++) col.set([...v, 0], (i + j) * 4) }
    h2.setAttribute('aTone', new T.BufferAttribute(col, 4)); list.push(h2)
    add(new T.BoxGeometry(5.4, 3.4, 17).translate(0, -10.6, -3), 0x2b2118); add(new T.BoxGeometry(5.5, 1.2, 15).translate(0, -10.1, -3), 0xffb14a, .8); add(new T.BoxGeometry(6.2, .5, 18).translate(0, -8.8, -3), 0xd9a441); add(new T.BoxGeometry(6.2, .5, 18).translate(0, -12.4, -3), 0xd9a441)
    for (const s of [-1, 1]) { add(new T.BoxGeometry(9, .5, 7).translate(s * 7, 1, 25), 0x14233c); for (const z of [-10, 10]) add(new T.BoxGeometry(7, .8, 1.4).translate(s * 11.5, -2.5, z), 0x4a4d55) }
    add(new T.BoxGeometry(.5, 11, 8).translate(0, 7, 25), 0x14233c); add(new T.SphereGeometry(1.0, 14, 10).translate(3.4, 1.8, -27.4), 0xff3322, 1); add(new T.SphereGeometry(1.0, 14, 10).translate(-3.4, 1.8, -27.4), 0xff3322, 1); add(new T.ConeGeometry(2.4, 6.5, 6).rotateX(-Math.PI / 2).translate(0, -.6, -33), 0xd9a441)
    const g = mergeGeometries(list), mesh = new T.Mesh(g, skin('ship')); mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; scene.add(mesh)
    const podGeo = mergeGeometries([paintAll(lathe([[0, -2.6], [1.0, -2.3], [1.45, -.9], [1.4, 1.2], [.8, 2.5], [0, 2.7]], 20).rotateX(Math.PI / 2), 0xb23a22), paintAll(new T.TorusGeometry(1.42, .14, 8, 24).translate(0, 0, -.7), 0xd9a441), paintAll(new T.TorusGeometry(1.42, .14, 8, 24).translate(0, 0, 1), 0xd9a441)])
    const bladeGeo = paintAll(new T.BoxGeometry(5.6, .34, .1), 0xd8d2c0)
    const box = (x0, y0, z0, x1, y1, z1) => ({min: new V(x0, y0, z0), max: new V(x1, y1, z1), kind: 'ship'})
    const boxes = [box(-7.4, -6.2, -14, 7.4, 6.6, 12), box(-8.8, -3.4, -11, 8.8, 3.4, 9), box(-4.6, -8.6, -10, 4.6, 8.9, 8), box(-4.8, -4.6, -25, 4.8, 4.9, -14), box(-4.4, -4.2, 12, 4.4, 4.4, 24), box(-2.7, -12.7, -11.6, 2.7, -8.6, 5.6)]
    const pods = []
    for (const s of [-1, 1]) for (const z of [-10, 10]) { const pb = box(s * 15 - 1.4, -4, z - 2.4, s * 15 + 1.4, -1.1, z + 2.4); boxes.push(pb); const pm = new T.Mesh(podGeo, skin('pod')), pr = new T.Mesh(bladeGeo, pm.material); pr.position.z = 2.95; pm.add(pr); pm.position.set(s * 15, -2.5, z); mesh.add(pm); pm.castShadow = true; pods.push({mesh: pm, prop: pr, local: new V(s * 15, -2.5, z), box: pb, position: new V(), off: false, radius: 2.1, hp: 3, max: 3, foe: true, pod: true, hot: 0}) }
    const heart = {local: new V(0, -14, -3), position: new V(), off: true, radius: 2.0, hp: 4, max: 4, foe: true, heart: true, hot: 0, mesh: new T.Mesh(paintAll(new T.IcosahedronGeometry(1.9, 1), 0xff7a24, 1), skin('heart'))}
    heart.mesh.position.copy(heart.local); heart.mesh.visible = false; mesh.add(heart.mesh)
    boss = {mesh, pods, heart, mover: solids.addMover(boxes, {kind: 'ship'}), a: -1.2, tilt: 0, pitch: 0, y: 150, sink: 0, volley: 4, brood: 6, dead: 0, position: new V()}
    sound.play.horn(); ctx.banner('The Collector', 'Break its four engines'); moveBoss(0)
  }
  function moveBoss(dt) {
    const s = boss, alive = s.pods.filter(p => !p.off).length
    s.a += dt * .055 * (alive ? 1 : .4)
    const cx = 0, cz = 300, r = 150, wantY = s.dead ? -60 : alive ? 92 : 62
    s.y = s.dead ? s.y - dt * (4 + s.dead * 3.2) : damp(s.y, wantY, .5, dt)
    s.mover.begin(); s.position.set(cx + Math.cos(s.a) * r * 1.35, s.y, cz + Math.sin(s.a) * r)
    const lost = s.pods.reduce((v, p) => { if (p.off) { v.x += Math.sign(p.local.x); v.z += Math.sign(p.local.z) } return v }, {x: 0, z: 0})
    s.tilt = damp(s.tilt, -lost.x * .10 + Math.sin(time * .5) * .02, .8, dt); s.pitch = damp(s.pitch, lost.z * .06 + (s.dead ? .35 : 0), .8, dt)
    s.mover.position.copy(s.position); s.mover.quaternion.setFromEuler(e.set(s.pitch, Math.atan2(Math.sin(s.a) * r * 1.35, -Math.cos(s.a) * r), s.tilt, 'YXZ')); s.mover.commit()
    s.mesh.position.copy(s.position); s.mesh.quaternion.copy(s.mover.quaternion)
    for (const p of [...s.pods, s.heart]) { s.mover.toWorld(p.local, p.position); p.hot = damp(p.hot, p.heart ? .5 : 0, 5, dt); p.mesh.material.userData.hot.value = p.hot }
    for (const p of s.pods) { if (!p.off) p.prop.rotation.z += dt * 26; else if (Math.random() < dt * 14) fx.puff(p.position, a.set(0, 3, 0), 1.6 + Math.random(), 1.8, [.12, .11, .11], .7) }
  }
  function stepBoss(dt) {
    const s = boss; moveBoss(dt)
    if (s.dead) {
      s.dead += dt
      if (Math.random() < dt * 9) { s.mover.toWorld(a.set((Math.random() - .5) * 14, (Math.random() - .5) * 12, (Math.random() - .5) * 50), b); burst(b, 1.6) }
      if (s.position.y < WATER - 4 || s.dead > 9) { fx.splash(a.copy(s.position).setY(WATER), 3); sound.play.splash(1); scene.remove(s.mesh); s.mover.off = true; solids.movers.splice(solids.movers.indexOf(s.mover), 1); boss = null; end(true) }
      return
    }
    const d = s.position.distanceTo(body.pos)
    s.volley -= dt; s.brood -= dt
    if (s.volley <= 0 && d < 130) { s.volley = s.heart.off ? 3.4 : 2.1; s.mover.toWorld(b.set(0, -12.8, -9), c); for (let i = -2; i <= 2; i++) shootAt(c, i * .10, 30); sound.play.bolt(pan(c)) }
    if (s.brood <= 0 && birds.length < 4) { s.brood = 13; for (const x of [-6, 6]) spawn(Math.random() < .3 ? 'jay' : 'pie', s.mover.toWorld(b.set(x, -14, 6), c)); sound.play.caw(pan(c)) }
  }
  const pan = p => { a.subVectors(p, body.pos); return clamp((a.x * Math.cos(ctx.yaw()) - a.z * Math.sin(ctx.yaw())) / 30, -1, 1) }
  function burst(p, k = 1) { fx.sparks(p, 22 * k | 0, 18 * k); fx.chips(p, UP, 14, [.09, .1, .13], .16 * k, 11); for (let i = 0; i < 9; i++) fx.puff(p, a.set((Math.random() - .5) * 9, Math.random() * 7, (Math.random() - .5) * 9), .7 * k + Math.random() * k, .9 + Math.random() * .7, i < 3 ? [2.6, 1.1, .3] : [.16, .15, .15], .75); fx.ring(p, UP, 5 * k, .45, [1, .7, .3]); sound.play.crash(Math.min(1.4, k)); ctx.shake(.35 * k) }

  function shootAt(from, spread, speed) {
    if (bolts.length > 38) return
    // Lead the target, but only partly: moving fast should be enough to dodge.
    a.copy(body.pos).addScaledVector(UP, 1).addScaledVector(body.vel, from.distanceTo(body.pos) / speed * .55).sub(from).normalize().applyAxisAngle(UP, spread)
    bolts.push({p: from.clone(), v: a.clone().multiplyScalar(speed), t: 4})
  }
  function hurt(from) {
    if (hurtTime > 0 || over) return
    health--; hurtTime = 1.3; ctx.hurt(); sound.play.hurt(); body.vel.addScaledVector(a.subVectors(body.pos, from).setY(.4).normalize(), 9)
    if (health <= 0) end(false)
  }
  function strike(t, dir) {
    if (t.off) return
    const hard = ctx.strikeSpeed() > 41 ? 2 : 1
    t.hp -= hard; t.hot = 2; t.stun = 1.1; chain++; ctx.score('strike', hard); sound.play.strike(1); fx.sparks(t.position, 20, 20); fx.ring(t.position, dir, 3.4, .35, [1, .9, .6]); ctx.shake(.42); ctx.hitstop(hard > 1 ? .09 : .055)
    if (t.vel) t.vel.copy(dir).multiplyScalar(26)
    if (t.hp > 0) return
    t.off = true
    if (t.pod) { burst(t.position, 2); t.box.off = true; t.mesh.visible = false; ctx.score('wreck', 1.5); const left = boss.pods.filter(p => !p.off).length; ctx.toast(left ? `${left} engine${left > 1 ? 's' : ''} left` : 'Its furnace is open, under the hull', 'W'); if (!left) { boss.heart.off = false; boss.heart.mesh.visible = true; sound.play.horn() } return }
    if (t.heart) { burst(t.position, 3); t.mesh.visible = false; boss.dead = .01; boss.mover.noLine = true; ctx.score('wreck', 4); for (const x of birds) x.hp = 0; ctx.banner('Going down', ''); return }
    kills++; ctx.score('wreck', t.k.points)
  }
  function remove(i) { const d = birds[i]; scene.remove(d.mesh); d.mesh.material.dispose(); birds.splice(i, 1); burst(d.position, d.k.size); if (kills % 4 === 0 && health < MAX) drops.push({p: d.position.clone(), t: 14}) }
  function end(won) { if (over) return; over = true; ctx.save.data.watch = Math.max(ctx.save.data.watch || 0, won ? 7 : wave - 1); ctx.save.write(); ctx.finishWatch({won, wave, kills, time}) }

  function clear() { for (const d of birds) { d.off = true; scene.remove(d.mesh); d.mesh.material.dispose() } birds.length = bolts.length = drops.length = 0; boltMesh.count = 0; if (boss) { scene.remove(boss.mesh); boss.mover.off = true; const i = solids.movers.indexOf(boss.mover); if (i >= 0) solids.movers.splice(i, 1); for (const p of [...boss.pods, boss.heart]) p.off = true; boss = null } }
  function step(dt) {
    if (!on) return
    if (!over) time += dt
    hurtTime = Math.max(0, hurtTime - dt)
    if (!birds.length && !boss && !over) { rest -= dt; if (rest <= 0) { rest = 2.6; next() } }
    const P = c.copy(body.pos).setY(body.pos.y + 1.1).clone()
    for (let i = birds.length - 1; i >= 0; i--) {
      const d = birds[i], k = d.k
      if (d.hp <= 0) { d.off = true; remove(i); continue }
      d.a += dt * d.turn * .42; d.stun = Math.max(0, d.stun - dt); d.avoid -= dt
      a.set(P.x + Math.cos(d.a) * d.r, Math.max(8, P.y + d.h), P.z + Math.sin(d.a) * d.r)
      if (d.lunge > 0) { d.lunge -= dt; if (d.position.distanceTo(P) < 1.9) { hurt(d.position); d.lunge = 0 } }
      else {
        b.subVectors(a, d.position); const far = b.length()
        const want = Math.min(far * 1.4, k.speed + Math.max(0, far - 24) * 1.1); b.multiplyScalar(want / Math.max(far, .1))
        for (const o of birds) if (o !== d) { const s = a.subVectors(d.position, o.position), l = s.length(); if (l < 6 && l > .01) b.addScaledVector(s, (6 - l) * 1.5 / l) }
        if (d.stun <= 0) d.vel.lerp(b, 1 - Math.exp(-dt * 2.6)); else d.vel.multiplyScalar(Math.exp(-dt * 3))
      }
      if (d.avoid <= 0) { d.avoid = .12; const l = d.vel.length(); if (l > 1) { const hit = solids.ray(d.position, a.copy(d.vel).multiplyScalar(1 / l), l * .45 + 1, .9, false); if (hit) { d.vel.addScaledVector(hit.normal, 12); d.vel.y += 9; d.lunge = 0 } } }
      d.position.addScaledVector(d.vel, dt); d.position.y = Math.max(3, d.position.y)
      const seen = d.position.distanceTo(P)
      d.shoot -= dt
      if (d.shoot < .75 && d.wind <= 0 && !over && seen < 58) { d.wind = 1; sound.play.charge(pan(d.position)) }
      if (d.shoot <= 0) {
        d.shoot = (d.kind === 'jay' ? 3 : d.kind === 'crow' ? 2.4 : 2.7) + Math.random() * 1.8; d.wind = 0
        const los = seen < 58 && !solids.ray(d.position, a.subVectors(P, d.position).normalize(), Math.max(.1, seen - 1), 0, false)
        if (los && !over) { if (d.kind === 'jay') { d.lunge = .95; d.vel.copy(a.copy(P).addScaledVector(body.vel, .35).sub(d.position).normalize()).multiplyScalar(46); sound.play.caw(pan(d.position)) } else { for (const s of d.kind === 'crow' ? [-.14, 0, .14] : [0]) shootAt(d.position, s, 33); sound.play.bolt(pan(d.position)) } }
      }
      d.hot = damp(d.hot, d.wind ? 1 : 0, 7, dt)
      const yaw = Math.atan2(-(P.x - d.position.x), -(P.z - d.position.z)); d.yaw += wrap(yaw - d.yaw) * (1 - Math.exp(-dt * 6))
      d.mesh.position.copy(d.position); d.mesh.position.y += Math.sin(time * 3 + d.a * 5) * .12
      a.copy(d.vel).applyAxisAngle(UP, -d.yaw); d.mesh.rotation.set(clamp(a.z * .025, -.6, .6) + (d.stun > 0 ? Math.sin(time * 30) * .4 : 0), d.yaw, clamp(-a.x * .03, -.6, .6), 'YXZ')
      d.rotors[0].rotation.y += dt * 50; d.rotors[1].rotation.y -= dt * 50
      d.mesh.material.userData.hot.value = d.hot
    }
    for (let i = bolts.length - 1; i >= 0; i--) {
      const s = bolts[i]; s.t -= dt; const l = s.v.length() * dt, hit = solids.ray(s.p, a.copy(s.v).normalize(), l, 0, false); s.p.addScaledVector(s.v, dt)
      if (s.p.distanceTo(P) < 1.15 && !over) { hurt(s.p); fx.sparks(s.p, 12, 9); bolts.splice(i, 1); continue }
      if (hit || s.t <= 0) { if (hit) fx.sparks(s.p, 7, 8); bolts.splice(i, 1) }
    }
    for (let i = drops.length - 1; i >= 0; i--) { const s = drops[i]; s.t -= dt; const l = s.p.distanceTo(P); s.p.lerp(P, 1 - Math.exp(-dt * (l < 30 ? 3 : .8))); if (Math.random() < dt * 24) fx.puff(s.p, a.set(0, 1, 0), .3, .6, [1.6, .5, .5], .8); if (l < 1.8) { health = Math.min(MAX, health + 1); sound.play.heal(); drops.splice(i, 1); ctx.toast('Patched up', 'V') } else if (s.t < 0) drops.splice(i, 1) }
    if (boss) stepBoss(dt)
  }
  function draw() {
    boltMesh.count = bolts.length; bolts.forEach((s, i) => { q.setFromUnitVectors(UP, a.copy(s.v).normalize()); boltMesh.setMatrixAt(i, m.compose(s.p, q, b.set(.8, 2.6, .8))) }); boltMesh.instanceMatrix.needsUpdate = true
  }
  return {
    start() { clear(); on = true; over = false; wave = kills = time = chain = 0; health = MAX; rest = 1.6; hurtTime = 2 }, stop() { on = false; clear() },
    step, draw, strike, skip(w) { wave = w - 1; rest = 0; for (const d of birds) d.hp = 0 }, get on() { return on }, get over() { return over }, get health() { return health }, max: MAX, get wave() { return wave }, get kills() { return kills }, get waves() { return WAVES.length }, get boss() { return boss },
    get targets() { const t = birds.filter(d => !d.off); if (boss && !boss.dead) t.push(...boss.pods.filter(p => !p.off), ...(boss.heart.off ? [] : [boss.heart])); return t },
    get left() { return birds.length }, get hurtTime() { return hurtTime }
  }
}
