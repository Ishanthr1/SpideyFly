import * as T from 'three'
import {makePlan, solidify, WATER, SHORE, CANAL} from './plan.js'
import {createSolids} from './solids.js'
import {createBody, CHEST} from './body.js'
import {makeView, HOUR_ORDER, HOURS} from './view.js'
import {light} from './look.js'
import {buildTown} from './town.js'
import {readTern, makeHero, RIGS} from './hero.js'
import {makeMotion, TRICKS} from './motion.js'
import {makeLines} from './line.js'
import {makeEffects} from './effects.js'
import {makeLife} from './life.js'
import {makeInput} from './input.js'
import {makeRigging} from './rigging.js'
import {makeHoist} from './hoist.js'
import {makePost, makeLanterns, clock} from './post.js'
import {makeWatch} from './watch.js'
import {makeSchool} from './school.js'
import {makeSound} from './sound.js'
import {makeHud} from './hud.js'
import {makeSave, QUALITY} from './save.js'
import {makeUI} from './ui.js'
import {clamp, damp, sat, smoothstep, wrap} from './util.js'
import bin from './tern.bin'
import picture from './face.webp'

const V = T.Vector3, UP = new V(0, 1, 0), $ = s => document.querySelector(s)
const loadBar = $('#load b'), paint = () => new Promise(r => { const t = setTimeout(r, 60); requestAnimationFrame(() => { clearTimeout(t); setTimeout(r, 0) }) })
const progress = async k => { loadBar.style.width = k * 100 + '%'; await paint() }
const capture = DEBUG && location.hash.includes('capture')

async function boot() {
  const save = makeSave(), set = save.data.settings, canvas = $('#game')
  await progress(.08)
  const view = makeView(canvas, {...QUALITY[set.quality], resolution: set.resolution, blur: set.blur}), {scene, camera} = view
  const plan = makePlan(), solids = solidify(plan, createSolids()); await progress(.25)
  const town = buildTown(scene, plan); await progress(.45)
  const hero = makeHero(scene, await readTern(bin, picture)); await progress(.6)
  const body = createBody(solids), motion = makeMotion(hero, body), lines = makeLines(scene), fx = makeEffects(scene), life = makeLife(scene, plan, solids), rigging = makeRigging(camera, solids)
  const sound = makeSound(set), hud = makeHud($('#hud'))
  await progress(.75)
  view.setHour(set.hour); view.setStorm(set.storm, true); life.density = QUALITY[set.quality].crowd
  document.fonts?.load('20px "Dela Gothic One"'); document.fonts?.load('600 16px "Familjen Grotesk"')

  // Perches in a coarse grid, so aiming looks at tens of points, not thousands.
  const CELL = 40, cells = new Map(), cellKey = (x, z) => Math.floor(x / CELL) * 4096 + Math.floor(z / CELL)
  for (const p of plan.perches) { const k = cellKey(p.x, p.z); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(p) }
  function perchNear(at, high = 0) { let best = null, d = 1e9; for (const p of plan.perches) { if (p.y < high) continue; const l = (p.x - at.x) ** 2 + (p.z - at.z) ** 2 + (p.y - at.y) ** 2 * .7; if (l < d) { d = l; best = p } } return best }

  let ui
  const game = {
    save, sound, mode: 'menu', running: false, playing: false, hoist: null,
    command, begin, wear, settings: applySetting
  }
  const hoist = game.hoist = makeHoist({
    add: (f, kinds) => { hud.add(f); sound.play.flag(kinds) },
    bank: b => { hud.bank(b); sound.play.bank(b.kinds); if (b.value > save.data.best) { save.data.best = b.value; save.write(); if (b.value > 1500) ui.toast('Best hoist yet', 'A') } },
    lose: b => { hud.lose(b, b.reason); sound.play.lose() }
  })
  const input = makeInput(canvas, {
    command: name => { if (name === 'pause') { if (game.running) pause(); else if (ui.open === 'pause') resume(); else if (ui.open && ui.open !== 'done') { game.playing ? ui.show('pause') : ui.hide() } } else if (name === 'help') { if (game.running) pause(false); ui.show('manual') } else command(name) },
    unlocked: () => { if (game.running) pause() }, device: d => { document.body.classList.toggle('touch', d === 'touch'); $('#touch').hidden = d !== 'touch' || !game.running; lessonNow && ui.lesson(...lessonNow, d) },
    menuPad: i => { sound.start(); ui.pad(i) }
  })

  // -------------------------------------------------- shared by the modes
  let strikeNext = 0, quiet = false, drawWait = 0, lessonNow = null, hurt = 0, stop = 0, strikeFrom = 0, hidden = false, landed = 0
  const ctx = {
    scene, fx, sound, body, solids, save, score: (id, k) => hoist.add(id, k), toast: (s, f) => ui.toast(s, f), flash: s => ui.word(s, '', .95), banner: (a, b) => ui.word(a, b, 2.6), yaw: () => rigging.yaw, shake: v => rigging.shake(v), hitstop: t => { stop = Math.max(stop, t) }, hurt: () => { hurt = 1; rigging.shake(.7); if (hoist.flags.length) hoist.lose('Hit') },
    strikeSpeed: () => strikeFrom,
    place(p, yaw, air) { body.reset(p, yaw); motion.snap(); lines.clear(); rigging.snap(yaw, -.14); if (air) body.vel.set(0, 0, 0) },
    lesson: (l, n, of, i) => { lessonNow = l ? [l, n, of, i] : null; ui.lesson(l, n, of, i, input.device) },
    finishPost: r => { hoist.bank(); finish(() => ui.postDone(r)) }, finishWatch: r => { hoist.bank(); ui.word(r.won ? 'Down she goes' : 'Shot down', '', 2); finish(() => ui.watchDone(r), 1.9) }, schoolDone: () => finish(() => ui.schoolDone(), .4)
  }
  const post = makePost(ctx), lanterns = makeLanterns(ctx, plan), watch = makeWatch(ctx), school = makeSchool(ctx)
  let ending = 0, after = null
  function finish(then, wait = 1.1) { ending = wait; after = then }

  function begin(mode, arg) {
    sound.start(); ui.hide(); post.stop(); watch.stop(); school.stop(); hoist.reset(); hud.clear(); ending = 0; after = null; hurt = 0
    game.mode = mode; game.arg = arg; sound.mood = mode; document.body.dataset.view = 'play'; ui.card(null)
    if (mode === 'post') { const r = post.start(arg); setHour(r.route.hour, false) }
    else {
      setHour(set.hour, false)
      const spot = mode === 'watch' ? perchNear(new V(-20, 34, 250), 20) : perchNear(new V(80, 46, 330), 30)
      ctx.place(new V(spot.x, spot.y + .02, spot.z), 0)
      if (mode === 'watch') watch.start()
      if (mode === 'learn') { school.start(); ui.word('Learn the ropes', '', 1.8) }
      if (mode === 'free') { ui.word('Merrow', input.device === 'touch' ? 'Jump off, then hold Swing' : 'Jump off, then hold Shift', 2.8) }
    }
    game.playing = true; resume()
  }
  function resume() { ui.hide(); game.running = true; input.active = true; input.lock(); $('#touch').hidden = input.device !== 'touch'; document.body.dataset.view = 'play' }
  function pause(sheet = true) { if (!game.playing) return; game.running = false; input.active = false; $('#touch').hidden = true; save.write(); if (sheet) ui.show('pause') }
  function leave() { ui.hide(); post.stop(); watch.stop(); school.stop(); game.playing = game.running = false; input.active = false; game.mode = 'menu'; sound.mood = 'free'; hoist.reset(); hud.clear(); ui.card(null); $('#touch').hidden = true; document.body.dataset.view = 'menu'; setHour(set.hour, false); moor(); ui.refreshTail(); save.write() }
  function setHour(h, keep = true) { if (keep) { set.hour = h; save.write() } if (view.hour !== h) view.setHour(h) }
  function wear(id) { save.data.rig = id; save.write(); const r = hero.setRig(id); Object.assign(body.rig, {reach: 1, speed: 1, dive: 1, reel: 1, jump: 1, charges: 2}, r.stats); lines.tint.set(r.tint[2]); return r }
  function command(name) {
    if (['free', 'watch', 'learn'].includes(name)) return begin(name)
    if (name === 'resume') resume(); else if (name === 'leave') leave(); else if (name === 'again') begin(game.mode, game.arg)
    else if (name === 'hour') { const next = HOUR_ORDER[(HOUR_ORDER.indexOf(view.hour) + 1) % 3]; setHour(next); ui.refreshTail(); if (game.running) ui.toast(HOURS[next].label, 'J') }
    else if (name === 'weather') { set.storm = set.storm ? 0 : 1; view.setStorm(set.storm); save.write(); ui.refreshTail(); if (game.running) ui.toast(set.storm ? 'Rain coming in' : 'Clearing up', 'W') }
    else if (name === 'mute') { sound.muted = !sound.muted; ui.refreshTail(); if (game.running) ui.toast(sound.muted ? 'Sound off' : 'Sound on', 'Q') }
    else if (name === 'hud') { hidden = !hidden; document.body.dataset.hud = hidden ? 'off' : 'on' }
    else if (name === 'reset' && game.playing) { if (game.mode === 'post') return begin('post', game.arg); hoist.bank('reset'); const p = perchNear(body.pos, 18); ctx.place(new V(p.x, p.y + .02, p.z), rigging.yaw); if (!game.running) resume() }
  }
  function applySetting(k) {
    if (k === 'quality' || k === 'resolution' || k === 'blur') { view.configure({...QUALITY[set.quality], resolution: set.resolution, blur: set.blur}); life.density = QUALITY[set.quality].crowd; scaleNow = 1; plain = false }
    input.sensitivity = set.sensitivity; input.invert = set.invert; sound.set({volume: set.volume, music: set.music, effects: set.effects}); if (!set.adaptive) { scaleNow = 1; view.scale(1) } clearTimeout(applySetting.t); applySetting.t = setTimeout(() => save.write(), 300)
  }

  // ------------------------------------------------- what the body reports
  const p = new V(), q = new V(), pullEnds = [null, null]; let pullAge = 9, chain = 0, peak = 0, shaveWait = 0, lineWas = 0, reeling = 0, stepWas = 0, wake = 9, trickNow = null
  const panOf = at => { p.subVectors(at, body.pos); return clamp((p.x * Math.cos(rigging.yaw) - p.z * Math.sin(rigging.yaw)) / 26, -1, 1) }
  function react(e) {
    motion.event(e); if (game.mode === 'learn') school.event(e)
    const s = save.data.stats, k = sound.play
    if (e.type === 'throw') { lines.hold(e.hand); k.throw(panOf(e.anchor), e.length); s.swings++; if (peak - body.pos.y > 52) hoist.add('drop', Math.min(2, (peak - body.pos.y) / 60)); peak = body.pos.y; lineWas = e.length }
    else if (e.type === 'release') { lines.release(body.vel); k.release(e.clean, chain); if (e.clean) { chain++; s.clean++; hoist.add('clean', 1 + sat((e.speed - 25) / 40)); body.chestAt(p); fx.pennants(p, body.vel, 12, 8); fx.ring(p, q.copy(body.vel).normalize(), 3.6, .45, [1, .78, .25], .8); rigging.kick(.5) } else chain = 0; peak = body.pos.y }
    else if (e.type === 'taut') { k.taut(e.force); rigging.kick(e.force * .8) }
    else if (e.type === 'bend') { k.taut(.3); fx.sparks(e.anchor, 6, 6) }
    else if (e.type === 'miss') k.miss()
    else if (e.type === 'jump') { k.jump(e.power); if (e.power > .3) fx.dust(body.pos, 12, 1 + e.power) }
    else if (e.type === 'land') {
      const f = e.fall; landed = f > 9 ? .4 : 0; k.land(f, e.roll); if (f > 7) fx.dust(body.pos, Math.min(26, 5 + f * .7 | 0), .7 + f * .035); if (f > 21) { fx.ring(q.copy(body.pos).setY(body.pos.y + .06), UP, 2 + f * .09, .4, [.95, .9, .8], .5); rigging.shake(sat(f / 60)) }
      if (body.support) { life.bump(body.support, .4 + f * .03); hoist.add('stowaway') }
      if (peak - body.pos.y > 52) hoist.add('drop', Math.min(2, (peak - body.pos.y) / 60)); hoist.bank('land'); peak = body.pos.y; chain = 0
    }
    else if (e.type === 'tangle') { trickNow = null; hoist.lose('Tangled'); rigging.shake(.5); k.bump(1) }
    else if (e.type === 'perch') { k.land(8, false); fx.dust(body.pos, 6, .7); peak = body.pos.y; perchClock = 0 }
    else if (e.type === 'launch') { k.launch(); hoist.add('launch'); fx.ring(body.pos, UP, 4, .4, [1, .85, .4]); fx.dust(body.pos, 10, 1.4); rigging.kick(1) }
    else if (e.type === 'zip') { k.zip(); for (const h of [0, 1]) lines.shoot(h, e.point, Math.min(1.2, body.pos.distanceTo(e.point) / 58 + .1)) }
    else if (e.type === 'hook') { k.zip(); strikeFrom = body.vel.length(); for (const h of [0, 1]) { const s = lines.shoot(h, e.point, .35); s.points[0] = e.point } }
    else if (e.type === 'pull') { k.pull(); pullAge = 0; pullEnds[0] = e.ends[0]; pullEnds[1] = e.ends[1]; for (const h of [0, 1]) if (e.ends[h]) lines.shoot(h, e.ends[h], .2); hoist.add('pull'); rigging.kick(1.1) }
    else if (e.type === 'wall') { k.bump(.5); fx.dust(q.copy(body.pos).addScaledVector(e.normal, -.3), 5, .6) }
    else if (e.type === 'walljump') { k.jump(.8); hoist.add('walljump'); fx.dust(q.copy(body.pos).addScaledVector(e.normal, -.3), 8, 1) }
    else if (e.type === 'mantle') { k.jump(.3); hoist.add('mantle') } else if (e.type === 'vault') k.jump(.3)
    else if (e.type === 'skim') { if (shaveWait <= 0) { shaveWait = 1; hoist.add('skim'); k.whoosh(.8) } fx.dust(e.point, 2, 1.1); if (Math.random() < .4) fx.sparks(e.point, 3, 8) }
    else if (e.type === 'bump') { k.bump(sat(e.force / 40)); rigging.shake(sat(e.force / 60)); fx.dust(e.point, 6, 1) }
    else if (e.type === 'dive') k.whoosh(1.4)
    else if (e.type === 'splash') { fx.splash(q.copy(body.pos).setY(WATER), sat(e.speed / 45) + .4); k.splash(sat(e.speed / 40) + .3); light.uWake.value.set(body.pos.x, body.pos.z, 0, 1); wake = 0; hoist.lose('Overboard') }
    else if (e.type === 'strike') { strikeNext = time + .42; watch.strike(e.target, e.direction); peak = body.pos.y }
    else if (e.type === 'edge') ui.word('The wind turns you round', '', 1.4)
  }
  let perchClock = 0
  function tricks(dt, i) {
    const flying = body.state === 'air' || body.state === 'swing'
    if (trickNow) {
      if (!motion.trick) { const t = trickNow; trickNow = null; body.tricking = false; if (flying) { hoist.add(t.id, 1); if (game.mode === 'learn') school.event({type: 'trick'}) } }
      // The last fifth of a trick is safe to land.
      else if (motion.trickAge > trickNow.time * .8) body.tricking = false
    } else if (i.trickEdge && flying && (body.airTime > .06 || body.state === 'swing')) {
      const key = i.x < -.5 ? 'left' : i.x > .5 ? 'right' : i.z < -.5 ? 'back' : body.diving ? 'dive' : body.vel.y > 13 && Math.abs(i.z) < .5 ? 'high' : i.z > .5 ? 'front' : 'none'
      trickNow = TRICKS.find(t => t.key === key); motion.startTrick(trickNow); body.tricking = true; sound.play.whoosh(1)
    }
  }

  // ------------------------------------------------------------ aiming
  const ndc = new V(), eyeRay = new V(); let hook = null, hookWait = 0
  const project = at => { ndc.copy(at).applyMatrix4(camera.matrixWorldInverse); const behind = ndc.z > -.1; ndc.applyMatrix4(camera.projectionMatrix); return {x: (ndc.x * .5 + .5) * innerWidth, y: (-ndc.y * .5 + .5) * innerHeight, u: ndc.x, v: ndc.y, behind} }
  function visible(at, foe) { body.chestAt(q); p.subVectors(at, q); const l = p.length(); const hit = solids.ray(q, p.multiplyScalar(1 / l), l, .1, foe); return !hit || hit.distance > l - (foe ? 3.2 : 1.1) }
  function aim() {
    const aspect = camera.aspect, list = [], reach = 78 * body.rig.reach
    if (watch.on) for (const t of watch.targets) { const d = t.position.distanceTo(body.pos); if (d > (t.pod || t.heart ? 74 : 58)) continue; const s = project(t.position); if (s.behind) continue; const off = Math.hypot(s.u * aspect, s.v); if (off < .75) list.push({t, d, off: off * .55 + d * .0022, foe: true, at: t.position}) }
    if (!list.length) {
      const n = Math.ceil(reach / CELL), cx = Math.floor(body.pos.x / CELL), cz = Math.floor(body.pos.z / CELL)
      for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) for (const k of cells.get((cx + i) * 4096 + cz + j) || []) {
        const dx = k.x - body.pos.x, dy = k.y - body.pos.y, dz = k.z - body.pos.z, d = Math.hypot(dx, dy, dz); if (d < 7 || d > reach) continue
        const s = project(q.set(k.x, k.y + .3, k.z)); if (s.behind) continue
        const off = Math.hypot(s.u * aspect, s.v); if (off > .52) continue
        list.push({k, d, off: off + Math.abs(d - 34) * .0016 + (k.kind === 'roof' ? .04 : 0), at: new V(k.x, k.y + .5, k.z)})
      }
    }
    list.sort((a, b) => a.off - b.off); hook = null
    for (let i = 0; i < Math.min(5, list.length); i++) if (visible(list[i].at, !!list[i].foe)) { hook = list[i]; break }
  }

  // ------------------------------------------------------------- menu view
  const berth = plan.perches.filter(k => k.kind === 'boom').sort((a, b) => b.z - a.z || a.x - b.x).find(k => lanterns.spots.every(s => s.distanceTo(new V(k.x, k.y, k.z)) > 9))
  function moor() { body.reset(new V(berth.x, berth.y + .02, berth.z), .16 + Math.PI - .78); body.step(1 / 120, body.facing, idle); motion.snap(); lines.clear(); fresh = true; if (hero.rig.id !== save.data.rig) wear(save.data.rig) }
  const idle = {x: 0, z: 0, jump: false, jumpEdge: false, swing: false, swingEdge: false, dive: false, sprint: false, sprintHeld: false}
  let fresh = true, menuYaw = 0, menuSide = 0, menuDist = 4, menuFov = 46, menuY = 1
  function menuCamera(dt, time) {
    // Tern stands to the right of the hoist. Trying on a rig swings the view round to the front.
    const wide = innerWidth > 900 && innerWidth > innerHeight, rigs = ui.open === 'rigs', sheetOpen = !!ui.open, f = body.facing
    const yaw = (rigs ? f - Math.PI + .3 : .16) + Math.sin(time * .11) * (rigs ? .12 : .16), side = !wide ? 0 : rigs ? .10 : sheetOpen ? .10 : -.52, dist = rigs ? 4.7 : wide ? 4.4 : 6.6, k = fresh ? 1e3 : 2.6
    menuYaw = fresh ? yaw : menuYaw + wrap(yaw - menuYaw) * (1 - Math.exp(-dt * k)); menuSide = damp(menuSide, side, k, dt); menuDist = damp(menuDist, dist, k, dt); menuY = damp(menuY, rigs ? 1.02 : wide ? 1.35 : .5, k, dt); menuFov = damp(menuFov, rigs ? 34 : 50, k, dt); fresh = false
    const bx = Math.sin(menuYaw), bz = Math.cos(menuYaw)
    camera.fov = menuFov; camera.position.set(body.pos.x + bx * menuDist, body.pos.y + menuY + .28, body.pos.z + bz * menuDist)
    p.set(body.pos.x, body.pos.y + menuY + (rigs ? -.12 : .22), body.pos.z).addScaledVector(q.set(bz, 0, -bx), menuSide * menuDist * .55)
    camera.up.set(0, 1, 0); camera.lookAt(p); camera.updateProjectionMatrix(); camera.updateMatrixWorld()
  }

  // -------------------------------------------------------------- the frame
  let time = 0, quick = 0, sideForce = 0, yawWas = 0, turnRate = 0
  function frame(dt, forced) {
    const i = forced ? Object.assign(input.read(dt), forced) : input.read(dt), live = game.running && !ending || game.running && game.mode !== 'post'
    if (stop > 0) { stop -= dt; dt *= .06 }
    time += dt; const simulate = game.running || !game.playing
    if (simulate) {
      const steps = Math.max(1, Math.ceil(dt * 120 - 1e-6)), h = dt / steps, steer = game.running && !(ending && game.mode !== 'free') ? i : idle, yaw = game.running ? rigging.yaw : body.facing
      if (game.running) {
        if (i.hookEdge && hook && !ending) { if (hook.foe) { if (time > strikeNext) body.startStrike(hook.t) } else body.startZip({point: new V(hook.k.x, hook.k.y, hook.k.z), kind: hook.k.kind}) }
        if (i.pullEdge && !ending) body.pull(rigging.yaw, rigging.pitch)
        tricks(dt, i)
      }
      for (let k = 0; k < steps; k++) {
        life.step(h, body.pos)
        if (game.playing) { body.step(h, yaw, k ? {...steer, jumpEdge: false, swingEdge: false} : steer); if (!ending) post.step(h, body); watch.step(h) } else body.step(h, body.facing, idle)
        for (const e of body.events.splice(0)) if (game.playing) react(e)
      }
    }
    const speed = body.vel.length(), s = save.data.stats
    if (game.running) {
      quick = rigging.update(dt, body, i, {fov: set.fov, shake: set.shake, follow: set.follow, touch: input.device === 'touch'})
      s.distance += speed * dt; s.time += dt; s.topSpeed = Math.max(s.topSpeed, speed); school.step(dt)
      peak = body.state === 'air' ? Math.max(peak, body.pos.y) : body.state === 'swing' ? peak : body.pos.y; if (body.state === 'swing') peak = Math.min(peak, Math.max(body.pos.y, peak))
      hoist.tick(dt, body.state === 'swing' || body.state === 'zip' || body.state === 'strike'); if (body.state === 'perch') { perchClock += dt; if (perchClock > .45) { hoist.bank('perch'); perchClock = -99 } }
      shaveWait -= dt
      if (shaveWait <= 0 && speed > 25 && !body.grounded && body.state !== 'wall' && body.state !== 'zip') { body.chestAt(q); for (const k of [-1, 1]) { p.set(-body.vel.z * k, 0, body.vel.x * k).normalize(); const near = solids.ray(q, p, 1.7, .05); if (near && near.solid.kind !== 'ground') { hoist.add('shave', 1 + sat((speed - 25) / 30)); sound.play.whoosh(1.7); shaveWait = 1.6; break } } }
      if (ending > 0) { ending -= dt; if (ending <= 0) { ending = 0; game.running = false; input.active = false; $('#touch').hidden = true; const f = after; after = null; f?.() } }
    } else if (!game.playing) menuCamera(dt, time)
    // ---- everything seen
    const moving = simulate ? dt : 0
    pullAge += moving; motion.update(Math.max(moving, 1e-5), time, {yaw: game.playing ? rigging.yaw : body.facing + Math.sin(time * .23) * .5, pitch: game.playing ? rigging.pitch : 0, pullAge, pullEnds})
    q.copy(body.vel).add(p.set(1.6 + Math.sin(time * .7), Math.sin(time * 1.3) * .5, -1.2)); hero.updateTails(moving, q, time)
    lines.update(moving, time, hero, camera, body.line); fx.update(moving, body.vel, game.playing ? smoothstep(speed, 24, 60) : 0, view.storm); life.draw(moving, body.pos, speed, landed > 0, camera); landed -= dt
    post.animate(time); lanterns.update(time, body, game.playing && game.running); watch.draw(); town.update(camera)
    if (wake < 6) { wake += moving; light.uWake.value.z = wake; light.uWake.value.w = Math.exp(-wake * .5) }
    if (body.state === 'ground' && speed > 1.5 || body.state === 'wall' && !body.wall?.slide) { const n = Math.floor(motion.phase * 2); if (n !== stepWas) { stepWas = n; sound.play.foot(sat(speed / 13) * .8 + .2); if (speed > 9 && body.state === 'ground') fx.dust(body.pos, 1, .5) } }
    if (body.line) { reeling = damp(reeling, Math.max(0, (lineWas - body.line.length) / Math.max(dt, .001)), 12, dt); lineWas = body.line.length } else reeling = 0
    hurt = damp(hurt, 0, 2.2, dt)
    sound.update(dt, {speed: game.playing ? speed : 3, height: body.pos.y, high: body.pos.y > 60, diving: body.diving, storm: view.storm, reeling, paused: !game.running, menu: !game.playing, kinds: hoist.kinds})
    draw(dt, i, speed)
    return view.render(time, body.pos, {dt, rush: game.running ? quick * .6 : 0, hurt})
  }

  const marks = [], points = [], hudState = {marks, points}
  function draw(dt, i, speed) {
    turnRate = damp(turnRate, wrap(rigging.yaw - yawWas) / Math.max(dt, .004), 10, dt); yawWas = rigging.yaw; sideForce = damp(sideForce, i.x * 6, 5, dt)
    marks.length = points.length = 0
    const playing = game.playing && game.running
    if (playing) {
      if (--hookWait <= 0) { hookWait = 3; if (body.state === 'zip' || body.state === 'strike') hook = null; else aim() }
      const bearing = at => Math.atan2(body.pos.x - at.x, body.pos.z - at.z)
      if (game.mode === 'free') for (const l of lanterns.near(body.pos, 420).slice(0, 4)) { marks.push({bearing: bearing(l.s), flag: 'I', seed: l.i, text: l.d < 150 ? `${Math.round(l.d)} m` : ''}); if (l.d < 90) { const s = project(q.copy(l.s).setY(l.s.y + 2.4)); if (!s.behind) points.push({...s, flag: 'I', text: '', behind: false}) } }
      const goal = post.goal; if (goal) { const s = project(goal); marks.push({bearing: bearing(goal), flag: 'Q', big: true, keep: true}); points.push({...s, flag: 'Q', text: `${Math.round(goal.distanceTo(body.pos))} m`}) }
      for (const t of watch.targets) { marks.push({bearing: bearing(t.position), flag: t.pod ? 'E' : 'U', keep: true}); if (t.pod || t.heart || t.position.distanceTo(body.pos) < 90) { const s = project(t.position); if (s.behind || Math.abs(s.u) > .9 || Math.abs(s.v) > .85) points.push({...s, flag: 'U', color: '#D8232A', text: ''}) } }
      const run = post.run
      if (run) ui.card(run.route.flag, clock(run.time), `Hoop ${Math.min(run.next + 1, run.l.hoops.length)} of ${run.l.hoops.length} · ${run.time < run.l.gold ? 'gold ' + clock(run.l.gold) : run.time < run.l.silver ? 'silver ' + clock(run.l.silver) : 'bronze ' + clock(run.l.bronze)}`)
      else if (watch.on) ui.card('U', watch.boss || watch.wave > watch.waves ? 'The Collector' : watch.wave ? `Wave ${watch.wave} of ${watch.waves}` : 'Stand by', watch.boss || watch.wave > watch.waves ? watch.over ? 'Down' : `${watch.boss?.heart.off ? 'Break its engines' : 'Into the furnace'}` : `${watch.left} Magpie${watch.left === 1 ? '' : 's'} left`)
      else if (game.mode === 'free') ui.card('I', `${lanterns.found.size} of 24`, 'Lanterns found')
    }
    let at = null; if (hook && playing) { const s = project(hook.foe ? hook.t.position : q.set(hook.k.x, hook.k.y + .35, hook.k.z)); if (!s.behind) at = {x: s.x, y: s.y, foe: hook.foe, distance: hook.d, key: input.device === 'pad' ? 'X' : input.device === 'touch' ? '' : 'E'} }
    const b = watch.boss
    Object.assign(hudState, {playing: game.playing && !ui.open, hidden, title: !game.playing && !ui.open, touch: input.device === 'touch', taut: body.state === 'swing' && !!body.line?.taut, load: body.line?.load || 0, airborne: !body.grounded, vy: body.vel.y, turn: turnRate * .12, side: sideForce, speed, total: hoist.total, kinds: hoist.flags.length ? hoist.kinds : 0, left: hoist.left, pending: hoist.pending, label: game.mode === 'free' && save.data.best ? `Best hoist ${save.data.best.toLocaleString('en-US')}` : '', yaw: rigging.yaw, hook: at, pulls: body.pulls, charges: body.rig.charges,
      health: watch.on ? watch.health : undefined, healthMax: watch.max, boss: b && !b.dead ? {name: b.heart.off ? 'Engines' : 'Furnace', parts: b.heart.off ? b.pods.map(x => Math.max(0, x.hp) / x.max) : [Math.max(0, b.heart.hp) / b.heart.max]} : null})
    drawWait += dt; if (!quiet) { hud.draw(drawWait, time, hudState); drawWait = 0 }
  }

  // ----------------------------------------------------------------- touch
  {
    const stick = $('#stick'), nub = $('#stick i'); let stickId = null, lookId = null, lx = 0, ly = 0
    const steer = e => { const r = stick.getBoundingClientRect(), x = (e.clientX - r.left - r.width / 2) / (r.width * .42), y = (e.clientY - r.top - r.height / 2) / (r.height * .42), l = Math.max(1, Math.hypot(x, y)); input.touch.x = x / l; input.touch.y = y / l; const c = Math.SQRT1_2, nx = x / l * 40, ny = y / l * 40; nub.style.transform = `translate(${(nx + ny) * c}px,${(ny - nx) * c}px)` }
    stick.addEventListener('pointerdown', e => { stickId = e.pointerId; stick.setPointerCapture(e.pointerId); steer(e) }); stick.addEventListener('pointermove', e => { if (e.pointerId === stickId) steer(e) })
    for (const n of ['pointerup', 'pointercancel']) stick.addEventListener(n, e => { if (e.pointerId === stickId) { stickId = null; input.touch.x = input.touch.y = 0; nub.style.transform = '' } })
    for (const b of document.querySelectorAll('#touch button')) {
      b.addEventListener('pointerdown', e => { e.preventDefault(); sound.start(); if (b.dataset.command) return pause(); b.setPointerCapture(e.pointerId); b.classList.add('down'); input.hold(b.dataset.hold, true, 'touch') })
      for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(n, () => { b.classList.remove('down'); if (b.dataset.hold) input.hold(b.dataset.hold, false, 'touch') })
    }
    canvas.addEventListener('pointerdown', e => { if (e.pointerType === 'touch' && game.running && lookId === null) { lookId = e.pointerId; lx = e.clientX; ly = e.clientY; canvas.setPointerCapture(e.pointerId) } })
    canvas.addEventListener('pointermove', e => { if (e.pointerId === lookId) { input.look((e.clientX - lx) * .0052, (e.clientY - ly) * .0042); lx = e.clientX; ly = e.clientY } })
    for (const n of ['pointerup', 'pointercancel']) canvas.addEventListener(n, e => { if (e.pointerId === lookId) lookId = null })
    if (matchMedia('(pointer:coarse)').matches && !matchMedia('(any-pointer:fine)').matches) { input.device = 'touch'; document.body.classList.add('touch'); if (!localStorageHas()) set.quality = 'medium', applySetting('quality') }
  }
  function localStorageHas() { try { return !!localStorage.getItem('halyard.v1') } catch { return false } }
  document.addEventListener('visibilitychange', () => { if (document.hidden) { if (game.running) pause(); sound.context?.suspend?.() } else sound.context?.resume?.() })
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); if (game.running) pause(false); fail('The graphics context was lost. Reload the page to carry on.') })

  ui = makeUI(game); ui.menu(); applySetting(''); wear(save.data.rig); moor()
  await view.prepare(k => { loadBar.style.width = 75 + k * 23 + '%' }); await paint()
  frame(1 / 60); await progress(1)
  document.body.dataset.view = 'menu'; $('#load').classList.add('done')
  $('#hoist button').focus({preventScroll: true})

  // Drop internal resolution when the display cannot hold its rate, and climb
  // back only after a long steady spell so it does not hunt.
  let last = performance.now(), slow = 0, steady = 0, average = 16, stalls = 0; var scaleNow = 1, plain = false
  // Fewer pixels first. If that is not enough, drop the costly extras as well.
  function relieve(by) {
    if (scaleNow > .5) { scaleNow = Math.max(.5, scaleNow - by); view.scale(scaleNow); return }
    if (plain) return
    plain = true; const q = QUALITY[set.quality]; view.configure({...q, shadows: Math.min(1, q.shadows), aa: 0, bloom: false, occlusion: false, blur: false, resolution: set.resolution}); view.scale(scaleNow)
  }
  function loop(now) {
    requestAnimationFrame(loop)
    const raw = now - last; last = now
    // One long gap is a hitch or a tab coming back. Several in a row is a slow machine.
    if (raw > 400) { if (set.adaptive && !document.hidden && ++stalls > 2) { stalls = 0; relieve(.25) } return frame(1 / 60) }
    stalls = 0
    average += (raw - average) * .06
    if (set.adaptive && !document.hidden) {
      slow = average > 20.5 ? slow + raw : Math.max(0, slow - raw * 2); steady = average < 17.4 ? steady + raw : 0
      if (slow > 900) { relieve(.1); slow = 0; steady = 0 }
      if (steady > 9000 && scaleNow < 1) { scaleNow = Math.min(1, scaleNow + .1); view.scale(scaleNow); steady = 0 }
    }
    frame(Math.min(.05, raw / 1000))
  }
  if (!capture) requestAnimationFrame(t => { last = t; loop(t) })
  if (DEBUG) window.pilot = {
    T, game, body, solids, plan, view, camera, rigging, hoist, watch, post, lanterns, school, life, motion, hero, input, ui, save, sound, hud, fx, begin, command, ctx,
    get hook() { return hook }, get scale() { return scaleNow },
    // Runs the real frame at 60 Hz without waiting for the display. `each` may
    // return an input record, and draws only the last frame.
    run(seconds, each, draw = true) { const n = Math.round(seconds * 60), was = view.render; let info; for (let k = 0; k < n; k++) { const f = typeof each === 'function' ? each(k / 60, k) : each; quiet = !draw || k < n - 1; if (quiet) view.render = () => null; info = frame(1 / 60, f || undefined); view.render = was; quiet = false } return info }
  }
}
function fail(message) { const l = $('#load'); l.className = 'fail'; l.querySelector('p').textContent = message }
boot().catch(e => { console.error(e); fail(/WebGL/i.test(e.message) ? 'This browser would not open a WebGL 2 view. Try a current Chrome, Edge, Firefox or Safari with hardware acceleration on.' : 'Halyard could not start: ' + e.message) })
