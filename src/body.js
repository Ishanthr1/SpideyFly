import {Vector3} from 'three'
import {clamp, damp, sat, smoothstep, wrap} from './util.js'
import {WATER, EDGE} from './plan.js'

// Tern's body. Input goes in, position and velocity come out, and anything the
// rest of the game should react to is reported as an event. There is no
// rendering in here, so test/body.mjs can fly whole routes in Node.
//
// The line is an inextensible constraint, not a scripted arc:
//   1. integrate gravity and steering on velocity
//   2. if the chest is at the end of the line, remove outward velocity
//   3. return part of the removed speed along the arc, so throwing a line at
//      an awkward angle bends your path instead of stopping you
const V = Vector3
const UP = new V(0, 1, 0), DOWN = new V(0, -1, 0)
export const CHEST = 1.15, RADIUS = .36
const SAMPLES = [.4, .95, 1.5]
export const TUNE = {
  gravity: 25, swingGravity: 27, fall: 58, dive: 86, run: 6.4, sprint: 13.6,
  reach: 78, minLine: 8, clearance: 3.4, reel: 17, topSpeed: 58, step: .62
}

export function createBody(solids, options = {}) {
  const pos = new V(), vel = new V(), events = []
  const chest = new V(), dir = new V(), wish = new V(), fwd = new V(), right = new V()
  const a = new V(), b = new V(), c = new V(), normal = new V(), delta = new V(), axis = new V()
  const rig = {reach: 1, speed: 1, dive: 1, reel: 1, jump: 1, charges: 2, ...options.rig}
  let state = 'air', age = 0, airTime = 0, support = null
  let facing = 0, charge = 0, charging = false, coyote = 0, buffer = 0
  let line = null, side = 1, throwDelay = 0, pending = 0, missDelay = 0, swings = 0
  let wall = null, wallEnergy = 0, wallDelay = 0, wallUp = 0
  let zip = null, launchWindow = 0, pulls = 2, pullDelay = 0
  let strike = null, diving = false, tricking = false, peakFall = 0, rolled = 0, assist = 1
  const emit = (type, data = {}) => events.push({type, ...data})
  const enter = next => { if (state !== next) { state = next; age = 0 } }

  function chestAt(out = chest) { return out.copy(pos).addScaledVector(UP, CHEST) }

  function reset(p, yaw = 0) {
    pos.copy(p); vel.set(0, 0, 0); facing = yaw
    line = wall = zip = strike = support = null
    charging = diving = tricking = false
    charge = coyote = buffer = throwDelay = pending = wallDelay = pullDelay = launchWindow = rolled = 0
    pulls = rig.charges; airTime = 0; events.length = 0
    state = 'air'; age = 0
  }

  // ------------------------------------------------------------------ line

  // Pick a real surface to throw to. The ideal point sits ahead, above and to
  // one side. Every solid nearby offers its own closest point to that ideal.
  // The best few must also be visible from the chest.
  function findAnchor(yaw, input) {
    chestAt()
    const flat = Math.hypot(vel.x, vel.z), speed = vel.length()
    fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw))
    if (flat > 6) {
      a.set(vel.x / flat, 0, vel.z / flat)
      if (a.dot(fwd) > -.2) fwd.multiplyScalar(.7).addScaledVector(a, .3).normalize()
    }
    right.set(-fwd.z, 0, fwd.x)
    const lean = Math.abs(input.x) > .3 ? Math.sign(input.x) : side
    const ahead = clamp(13 + speed * .42, 15, 36), rise = clamp(23 + speed * .16 + Math.max(0, -vel.y) * .12, 22, 36)
    const ideal = b.copy(chest).addScaledVector(fwd, ahead).addScaledVector(UP, rise).addScaledVector(right, lean * 8)
    const reach = TUNE.reach * rig.reach, picks = [], headroom = Math.max(0, vel.y) * .4
    const consider = (min, max, solid, mover) => {
      const top = max.y
      if (top < chest.y + 6.5 + headroom) return
      const p = c.set(clamp(ideal.x, min.x, max.x), clamp(ideal.y, min.y, max.y), clamp(ideal.z, min.z, max.z))
      // If the ideal point is inside a building, slide to its nearest face.
      if (p.x > min.x && p.x < max.x && p.z > min.z && p.z < max.z && p.y > min.y && p.y < max.y) {
        const px = chest.x < min.x ? min.x : chest.x > max.x ? max.x : null
        const pz = chest.z < min.z ? min.z : chest.z > max.z ? max.z : null
        if (px !== null) p.x = px
        else if (pz !== null) p.z = pz
        else return
      }
      p.y = Math.max(p.y, Math.min(top - .1, chest.y + 7))
      if (p.y < chest.y + 6.2) return
      const d = p.distanceTo(chest)
      if (d < TUNE.minLine || d > reach) return
      const forward = (p.x - chest.x) * fwd.x + (p.z - chest.z) * fwd.z
      const lateral = (p.x - chest.x) * right.x + (p.z - chest.z) * right.z
      if (forward < -2) return
      const score = p.distanceTo(ideal) + (forward < 6 ? (6 - forward) * 2.5 : 0) +
        (lateral * lean < 0 ? 5 : 0) + (solid.thin ? 9 : 0) + Math.max(0, Math.abs(lateral) - 15) * 1.6
      picks.push({p: p.clone(), d, score, solid, mover})
    }
    solids.around(chest, reach, s => { if (s.kind !== 'ground') consider(s.min, s.max, s, null) })
    for (const m of solids.movers) {
      if (m.off || m.noLine || m.position.distanceTo(chest) > reach + m.reach) continue
      for (const s of m.boxes) {
        if (s.off) continue
        const p = m.toWorld(a.copy(s.min).add(s.max).multiplyScalar(.5).setY(s.max.y), new V())
        const d = p.distanceTo(chest)
        if (p.y < chest.y + 6.2 || d < TUNE.minLine || d > reach) continue
        if ((p.x - chest.x) * fwd.x + (p.z - chest.z) * fwd.z < 0) continue
        picks.push({p, d, score: p.distanceTo(ideal) * .8, solid: s, mover: m})
      }
    }
    picks.sort((m, n) => m.score - n.score)
    for (let i = 0; i < Math.min(14, picks.length); i++) {
      const k = picks[i]
      dir.subVectors(k.p, chest).normalize()
      const hit = solids.ray(chest, dir, k.d + .4, 0)
      if (hit && hit.distance < k.d - .8) {
        // Something nearer is in the way. If it is high enough, take it.
        if (hit.point.y > chest.y + 7 && hit.distance > TUNE.minLine && hit.solid.kind !== 'ground')
          return {point: hit.point.clone().addScaledVector(hit.normal, .06), solid: hit.solid, mover: hit.mover, length: hit.distance}
        continue
      }
      return {point: k.p.clone(), solid: k.solid, mover: k.mover, length: k.d}
    }
    return null
  }

  function pivotFor(point, yaw, input) {
    const rx = Math.cos(yaw), rz = -Math.sin(yaw)
    const lateral = (point.x - chest.x) * rx + (point.z - chest.z) * rz
    const steer = Math.abs(input.x) > .3 && Math.sign(input.x) === Math.sign(lateral)
    const keep = steer ? lateral * .72 : clamp(lateral * .16, -2.4, 2.4)
    return new V(point.x + rx * (keep - lateral), point.y, point.z + rz * (keep - lateral))
  }

  function throwLine(yaw, input) {
    const pick = findAnchor(yaw, input)
    if (!pick) {
      if (missDelay <= 0) { emit('miss'); missDelay = .7 }
      throwDelay = .06
      return false
    }
    chestAt()
    right.set(Math.cos(yaw), 0, -Math.sin(yaw))
    const lateral = (pick.point.x - chest.x) * right.x + (pick.point.z - chest.z) * right.z
    const hand = lateral < 0 ? 0 : 1
    side = hand ? -1 : 1
    const under = solids.ray(chest, DOWN, 90, 0)
    const floor = under ? under.point.y : WATER
    // Leave the feet clear of the street at the bottom of the arc.
    const clear = pick.point.y - Math.max(floor, WATER) - TUNE.clearance - CHEST
    // The line you see goes to the facade. The arc is solved about a pivot moved
    // most of the way back over the street, so a throw at a wall does not end
    // on it. Steering toward the anchor keeps the full sideways pull.
    const pivot = pivotFor(pick.point, yaw, input)
    const reachNow = pivot.distanceTo(chest)
    line = {
      pivot, offset: pivot.clone().sub(pick.point), course: new V(-Math.sin(yaw), 0, -Math.cos(yaw)),
      anchor: pick.point, local: pick.mover ? pick.mover.toLocal(pick.point) : null, mover: pick.mover, solid: pick.solid,
      length: reachNow, goal: Math.max(5, Math.min(reachNow * .96, clear)), hand, bends: [], check: 0, feel: 0, push: 0, taut: 0, start: vel.length(), age: 0, load: 0
    }
    if (wall) wall = null
    diving = false; support = null; swings++
    pulls = Math.min(rig.charges, pulls + 1)
    enter('swing')
    emit('throw', {anchor: line.anchor, hand, length: line.length})
    return true
  }

  function release(leap = false, auto = false) {
    if (!line) return
    chestAt()
    const flat = Math.hypot(vel.x, vel.z), speed = vel.length()
    const dx = line.pivot.x - chest.x, dy = line.pivot.y - chest.y, dz = line.pivot.z - chest.z
    // Swing angle past the anchor, measured along travel. Positive is ahead.
    const along = flat > .1 ? -(dx * vel.x + dz * vel.z) / flat : 0
    const angle = Math.atan2(along, Math.max(.01, dy))
    const clean = !auto && vel.y > 1.5 && speed > 15 && angle > .3 && angle < 1.12
    if (clean) {
      const gain = 1 + .13 * (1 - Math.abs(angle - .72) / .6)
      vel.multiplyScalar(Math.min(gain, Math.max(1, TUNE.topSpeed * rig.speed / speed)))
      vel.y += 4.2
    } else if (vel.y > -6) vel.y += 2.2
    if (leap) { vel.y = Math.max(vel.y + 5, 11 * rig.jump) }
    emit('release', {clean, leap, angle, speed: vel.length(), hand: line.hand, anchor: line.anchor, length: line.length, bends: line.bends})
    line = null; airTime = 0
    throwDelay = .13
    enter('air')
  }

  function stepLine(dt, yaw, input) {
    line.age += dt
    if (line.mover) {
      if (line.mover.off || line.solid.off) return release()
      if (!line.bends.length) { line.mover.toWorld(line.local, line.anchor); line.pivot.copy(line.anchor).add(line.offset) }
    }
    chestAt()
    vel.y -= TUNE.swingGravity * dt
    // Steering acts across the line, never along it.
    axis.subVectors(line.pivot, chest)
    const dist = axis.length()
    axis.multiplyScalar(1 / Math.max(.001, dist))
    fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw)); right.set(-fwd.z, 0, fwd.x)
    wish.set(0, 0, 0).addScaledVector(fwd, Math.max(input.z, assist * .35) * 13).addScaledVector(right, input.x * 15)
    wish.addScaledVector(axis, -wish.dot(axis))
    vel.addScaledVector(wish, dt)
    // Bend the plane of the swing toward the camera so streets can be turned.
    const flat = Math.hypot(vel.x, vel.z)
    if (flat > 5) {
      const heading = Math.atan2(-vel.x, -vel.z), off = wrap(yaw - heading)
      if (Math.abs(off) < 2.2) turn(off * (1 - Math.exp(-dt * (1.5 + .5 * Math.abs(input.x)))))
      if (vel.x * line.course.x + vel.z * line.course.z > 0) line.course.lerp(c.set(vel.x / flat, 0, vel.z / flat), 1 - Math.exp(-dt * 3)).normalize()
    }
    // Feel for a facade on either side and lean away unless steering into it.
    line.feel -= dt
    if (line.feel <= 0) {
      line.feel = .04; line.push = 0
      for (const s of [-1, 1]) {
        const near = solids.ray(chestAt(), c.copy(right).multiplyScalar(s).addScaledVector(fwd, .6).normalize(), 6.5, .1, false)
        if (near && input.x * s < .3) line.push -= s * (1 - near.distance / 6.5)
      }
      chestAt()
    }
    if (line.push) vel.addScaledVector(right, line.push * 34 * dt)
    // Drive the downswing up to cruising speed. Above that only height helps.
    const speed = vel.length(), cruise = 40 * rig.speed
    if (speed > cruise + 3) vel.multiplyScalar(Math.exp(-dt * .05 * (speed - cruise - 3)))
    if (vel.y < 0 && speed < cruise && speed > 1) vel.multiplyScalar(1 + dt * 9.5 * (1 - speed / cruise) / Math.max(6, speed) * 2.4)

    // Reel in toward the planned length, faster while there is slack.
    if (line.length > line.goal) line.length = Math.max(line.goal, line.length - TUNE.reel * rig.reel * dt)
    if (dist < line.length - .6) line.length = Math.max(line.goal, damp(line.length, dist, 5, dt))
    const out = -vel.dot(axis)
    line.load = damp(line.load, 0, 6, dt)
    if (dist >= line.length) {
      if (out > 0) {
        const before = vel.length()
        vel.addScaledVector(axis, out)
        const after = vel.length()
        if (after > .5) vel.multiplyScalar(Math.min(1.9, (after + (before - after) * .8) / after))
        line.load = Math.max(line.load, sat(out / 20))
        if (!line.taut && out > 2) { line.taut = 1; emit('taut', {force: sat(out / 28), length: dist}) }
      }
      // Position correction, spread over a few steps so the camera never pops.
      const slack = Math.min(dist - line.length, 24 * dt)
      delta.copy(axis).multiplyScalar(slack)
      sweep(delta)
    }
    // A line that meets a corner bends around it and swings on, shorter.
    line.check -= dt
    if (line.check <= 0 && line.age > .15) {
      line.check = .05
      chestAt()
      dir.subVectors(line.anchor, chest); const d = dir.length(); dir.multiplyScalar(1 / d)
      const hit = solids.ray(chest, dir, d - .5, 0)
      if (hit && hit.distance < d - 1) {
        // Low corners are left alone: snagging on every cornice is no fun.
        const catches = hit.distance > 7 && hit.point.y > chest.y + 6 && line.bends.length < 3 && hit.solid !== line.solid
        if (catches) {
        line.bends.push(line.anchor.clone())
        line.anchor = hit.point.clone().addScaledVector(hit.normal, .14)
        line.pivot.copy(pivotFor(line.anchor, yaw, input))
        line.length = Math.min(line.length, line.pivot.distanceTo(chest))
        line.goal = Math.min(line.goal, line.length)
        emit('bend', {anchor: line.anchor})
        }
      }
    }
    if (dist < 3.2) return release()
    // Past the top of the arc there is nothing left to gain by holding on.
    const rise = line.pivot.y - chest.y
    if (assist && line.age > .35) {
      // Measured along the course of the swing. Velocity alone points
      // straight up near the top and would hold on for far too long.
      const ahead = -(axis.x * line.course.x + axis.z * line.course.z)
      if (ahead > .74 || (ahead > .45 && vel.y < 2.5) || rise < 1.5) { release(false, true); throwDelay = .2 }
    }
  }

  function turn(angle) {
    const s = Math.sin(angle), k = Math.cos(angle), x = vel.x, z = vel.z
    vel.x = x * k + z * s; vel.z = z * k - x * s
  }

  // --------------------------------------------------------------- contact

  function trace(move, len) {
    let first = null
    for (const y of SAMPLES) {
      const hit = solids.ray(a.copy(pos).addScaledVector(UP, y), move, len + .004, RADIUS)
      if (hit && (!first || hit.distance < first.distance)) { first = hit; first.level = y }
    }
    return first
  }
  // Move by d, stopping at the first contact. Returns that contact.
  function sweep(d) {
    const len = d.length()
    if (len < 1e-7) return null
    const unit = b.copy(d).multiplyScalar(1 / len), hit = trace(unit, len)
    pos.addScaledVector(unit, hit ? Math.max(0, hit.distance - .006) : len)
    return hit
  }

  function topOf(hit) { return hit.mover ? null : hit.solid.max.y }

  // Full motion for one step: sweep, slide, climb low edges.
  function travel(dt, onContact) {
    let left = dt
    for (let i = 0; i < 4 && left > 1e-6; i++) {
      delta.copy(vel).multiplyScalar(left)
      const len = delta.length()
      if (len < 1e-7) return
      const hit = sweep(delta)
      if (!hit) return
      // Charge only for ground actually covered. Charging for the safety gap
      // too would make running speed depend on the frame rate.
      left *= 1 - Math.min(1, Math.max(0, hit.distance - .006) / len)
      normal.copy(hit.normal)
      const top = topOf(hit)
      // Kerbs, parapets and planters under the step height are walked over.
      if (Math.abs(normal.y) < .3 && top !== null && top - pos.y > 0 && top - pos.y <= TUNE.step && vel.y < 7 && state !== 'swing') {
        c.copy(pos).setY(top + .02)
        if (!solids.ray(a.copy(c).addScaledVector(UP, .4), UP, 1.2, RADIUS * .8)) { pos.y = top + .02; continue }
      }
      const into = -Math.min(0, vel.dot(normal))
      if (onContact?.(hit, into) === false) return
      vel.addScaledVector(normal, into)
    }
  }

  function land(hit, fall) {
    support = hit.mover ?? null
    const flat = Math.hypot(vel.x, vel.z)
    line = null; wall = null
    const roll = fall > 15 && flat > 8, hard = fall > 21 && !roll
    if (tricking) emit('tangle')
    emit('land', {fall, roll, hard, diving, speed: flat})
    if (hard) { vel.x *= .15; vel.z *= .15 }
    if (roll) rolled = .55
    diving = false; pulls = rig.charges; airTime = 0; swings = 0; peakFall = 0
    vel.y = 0
    enter('ground')
  }

  function jump(power, yaw, input) {
    vel.y = (10.4 + 11.5 * power) * rig.jump
    const push = 2.4 + 9 * power
    if (input.z || input.x) vel.addScaledVector(wish.lengthSq() > .01 ? a.copy(wish).normalize() : fwd, push * .5)
    if (support) { a.subVectors(support.position, support.lastPosition) }
    support = null; coyote = 0; buffer = 0
    enter('air'); airTime = 0
    pos.y += .03
    emit('jump', {power})
  }

  // ---------------------------------------------------------------- states

  function heading(yaw, input) {
    fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw)); right.set(-fwd.z, 0, fwd.x)
    wish.set(0, 0, 0).addScaledVector(fwd, input.z).addScaledVector(right, input.x)
    if (wish.lengthSq() > 1) wish.normalize()
  }

  function stepGround(dt, yaw, input) {
    heading(yaw, input)
    rolled = Math.max(0, rolled - dt)
    const flat = Math.hypot(vel.x, vel.z)
    const pace = (input.sprint ? TUNE.sprint * rig.speed : TUNE.run) * (charging ? .72 : 1)
    const keep = rolled > 0 ? Math.max(pace, flat * .985) : pace
    const rate = flat > pace + 1 ? 3.4 : wish.lengthSq() > .01 ? 10 : 13
    vel.x = damp(vel.x, wish.x * keep, rate, dt); vel.z = damp(vel.z, wish.z * keep, rate, dt)
    if (wish.lengthSq() > .01) facing = facing + wrap(Math.atan2(-wish.x, -wish.z) - facing) * (1 - Math.exp(-dt * 13))
    // Hold to load the legs, release to jump. A tap still jumps at once.
    if (input.jump) { charging = true; charge = Math.min(1, charge + dt / .62) }
    else if (charging || buffer > 0) {
      const p = smoothstep(charge, .12, 1)
      charging = false; charge = 0
      return jump(p, yaw, input)
    } else charge = 0
    if (input.swing && !input.sprintHeld && throwDelay <= 0) {
      vel.y = 11.5; pos.y += .03; pending = .16; support = null
      emit('jump', {power: .1}); enter('air'); airTime = 0
      return
    }
    vel.y = -2
    let grounded = false
    travel(dt, (hit, into) => {
      if (hit.normal.y > .6) { grounded = true; support = hit.mover ?? null; return }
      const top = topOf(hit)
      if (input.sprint && top !== null && top - pos.y < 2.1 && top - pos.y > 0 && wish.dot(hit.normal) < -.4) {
        vel.y = Math.sqrt(2 * TUNE.gravity * (top - pos.y + .35)); grounded = false
        emit('vault'); enter('air'); airTime = 0
        return false
      }
      if (input.sprint && into > 7 && wish.dot(hit.normal) < -.45) { startWall(hit, yaw, input); return false }
    })
    if (state !== 'ground') return
    if (!grounded) {
      const under = solids.ray(a.copy(pos).addScaledVector(UP, .5), DOWN, .62, .22)
      if (under && under.normal.y > .6) { pos.y = under.point.y - .22 + .004; support = under.mover ?? null; grounded = true }
    }
    vel.y = 0
    if (!grounded) {
      coyote += dt
      if (coyote > .09) { support = null; vel.y = -1; enter('air'); airTime = 0; coyote = 0 }
    } else coyote = 0
  }

  function stepAir(dt, yaw, input) {
    airTime += dt
    heading(yaw, input)
    if (input.dive && !diving && airTime > .05) { diving = true; emit('dive') }
    if (!input.dive && diving) diving = false
    const flat = Math.hypot(vel.x, vel.z)
    const pull = TUNE.gravity * (diving ? 1.95 * rig.dive : tricking ? .8 : vel.y > 0 ? 1 : 1.08)
    vel.y = Math.max(-(diving ? TUNE.dive * rig.dive : TUNE.fall), vel.y - pull * dt)
    // Turn momentum toward the camera, then add a little push of our own.
    if (wish.lengthSq() > .01) {
      const want = Math.atan2(-wish.x, -wish.z)
      if (flat > 4) {
        const off = wrap(want - Math.atan2(-vel.x, -vel.z))
        if (Math.abs(off) < 2.4) turn(clamp(off, -1, 1) * (1 - Math.exp(-dt * 2.1)))
        else { vel.x *= Math.exp(-dt * 1.6); vel.z *= Math.exp(-dt * 1.6) }
      }
      const along = vel.x * wish.x + vel.z * wish.z
      if (along < 17) { vel.x += wish.x * 17 * dt; vel.z += wish.z * 17 * dt }
      facing += wrap(want - facing) * (1 - Math.exp(-dt * 5))
    }
    const drag = flat > 40 * rig.speed ? .22 : .035
    vel.x *= Math.exp(-dt * drag); vel.z *= Math.exp(-dt * drag)
    if (input.jumpEdge) buffer = .16
    if (launchWindow > 0 && input.jumpEdge) return launch(yaw)
    if (pending > 0) { pending -= dt; if (pending <= 0 && input.swing) { if (throwLine(yaw, input)) return } }
    // A held button waits for the top of the rise. A fresh press never waits.
    else if (input.swing && throwDelay <= 0 && airTime > .04 && (input.swingEdge || vel.y < 7 || airTime > 1.1) && throwLine(yaw, input)) return
    const fall = -vel.y
    travel(dt, (hit, into) => {
      if (hit.normal.y > .6) { land(hit, Math.max(0, fall)); return false }
      if (hit.normal.y < -.6) { vel.y = Math.min(0, vel.y); return }
      const climb = wish.dot(hit.normal) < -.25 || (input.swing && into > 3)
      if (wallDelay <= 0 && climb && !diving && vel.y > -40) { startWall(hit, yaw, input); return false }
      if (into > 14) emit('bump', {force: into, point: hit.point, normal: hit.normal})
    })
  }

  function startWall(hit, yaw, input) {
    // Speed carries onto the wall: head-on goes up, glancing goes along.
    normal.copy(hit.normal).setY(0).normalize()
    const speed = vel.length(), into = Math.max(0, -vel.dot(normal))
    a.copy(vel).addScaledVector(normal, into)
    const tangent = Math.hypot(a.x, a.z)
    wall = {normal: normal.clone(), point: hit.point.clone(), mover: hit.mover, step: 0, slide: false}
    wallEnergy = 1
    wallUp = clamp(into * .75 + Math.max(0, vel.y) * .6, 9, 25)
    vel.set(a.x, 0, a.z)
    if (tangent > .1) vel.multiplyScalar(Math.min(1, 24 / tangent))
    vel.y = tangent > into * 1.6 ? clamp(a.y * .5 + 4, -4, 9) : wallUp
    line = null; diving = false
    enter('wall')
    emit('wall', {speed, normal: wall.normal})
  }

  function stepWall(dt, yaw, input) {
    heading(yaw, input)
    const n = wall.normal
    const press = -wish.dot(n), tangentX = -n.z, tangentZ = n.x
    const along = wish.x * tangentX + wish.z * tangentZ
    wallEnergy = Math.max(0, wallEnergy - dt / 2.3)
    if (input.jumpEdge) {
      vel.set(vel.x * .7 + n.x * 12.5, 12.5 * rig.jump, vel.z * .7 + n.z * 12.5)
      wall = null; wallDelay = .3; pulls = Math.min(rig.charges, pulls + 1)
      enter('air'); airTime = 0
      return emit('walljump', {normal: n})
    }
    if (input.swing && input.swingEdge) {
      vel.set(vel.x + n.x * 9, Math.max(vel.y, 9), vel.z + n.z * 9)
      wall = null; wallDelay = .35; pending = .12
      enter('air'); airTime = 0
      return
    }
    const wants = press > .2 || Math.abs(along) > .3
    if (!wants || wallEnergy <= 0 || input.dive) {
      wall.slide = true
      vel.x = damp(vel.x, 0, 5, dt); vel.z = damp(vel.z, 0, 5, dt)
      vel.y = damp(vel.y, input.dive ? -20 : -5.5, 3.6, dt)
      if (input.dive && age > .4) { vel.addScaledVector(n, 3); wall = null; wallDelay = .4; enter('air'); return }
    } else {
      wall.slide = false
      const climb = 16.5 * (.45 + .55 * wallEnergy) * clamp(press, 0, 1)
      const run = 17 * along
      vel.x = damp(vel.x, tangentX * run, 4.4, dt); vel.z = damp(vel.z, tangentZ * run, 4.4, dt)
      vel.y = damp(vel.y, climb - (1 - clamp(press, 0, 1)) * 3 * (1 - wallEnergy), age < .25 ? 1.2 : 4.4, dt)
    }
    vel.addScaledVector(n, -vel.dot(n))
    if (vel.y <= 0) facing = facing + wrap(Math.atan2(n.x, n.z) - facing) * (1 - Math.exp(-dt * 8))
    travel(dt, (hit, into) => {
      if (hit.normal.y > .6) { land(hit, Math.max(0, -vel.y)); return false }
      if (hit.normal.y < -.6) { vel.y = Math.min(vel.y, 0); return }
      // An inside corner: turn onto the new face.
      if (hit.normal.dot(n) < .5 && into > 3) { n.copy(hit.normal).setY(0).normalize(); wallEnergy = Math.max(wallEnergy, .3) }
    })
    if (state !== 'wall') return
    // Still something to push against at the chest?
    const grip = solids.ray(chestAt(), a.copy(n).negate(), 1.25, .05)
    if (!grip) {
      const foot = solids.ray(b.copy(pos).addScaledVector(UP, .15), a, 1.25, .05)
      wallDelay = .22
      if (vel.y > 1 && (foot || age > .1)) {
        // Over the top. Carry some of the climb across the roof.
        const over = clamp(vel.y * .55, 5, 11)
        vel.copy(n).multiplyScalar(-over).setY(clamp(vel.y * .5, 6.8, 9.5))
        emit('mantle')
      } else vel.addScaledVector(n, -1.5)
      wall = null; enter('air'); airTime = 0
      return
    }
    // Hold a steady gap from the face.
    const gap = grip.distance + .05 - RADIUS - .05
    if (gap > .02) { delta.copy(n).multiplyScalar(-Math.min(gap, 6 * dt)); sweep(delta) }
    wall.point.copy(grip.point)
  }

  // ------------------------------------------------------- zip, pull, strike

  function startZip(target) {
    if (state === 'strike' || (zip && zip.age < .1)) return false
    chestAt()
    const d = a.copy(target.point).setY(target.point.y + .3).sub(chest).length()
    if (d < 4 || d > 96 * rig.reach) return false
    line = wall = null; diving = false
    zip = {target: target.point.clone(), kind: target.kind, age: 0, speed: Math.max(26, vel.length()), start: d}
    support = null
    enter('zip')
    emit('zip', {point: zip.target})
    return true
  }
  function stepZip(dt, yaw, input) {
    zip.age += dt
    if (zip.age < .09) { vel.multiplyScalar(Math.exp(-dt * 5)); vel.y -= 3 * dt; travel(dt); return }
    zip.speed = Math.min(66 * rig.reel, zip.speed + 190 * dt)
    a.copy(zip.target).addScaledVector(UP, .06).sub(pos)
    const d = a.length()
    if (input.jumpEdge && d < zip.speed * .34) zip.jump = true
    // Aim slightly high, then drop onto the mark.
    a.y += Math.min(3, d * .1)
    a.normalize()
    if (d <= zip.speed * dt + .35 || zip.age > 2.6) {
      if (d < 3) pos.copy(zip.target).addScaledVector(UP, .03)
      const quick = zip.jump
      vel.set(0, 0, 0); launchWindow = .3; pulls = rig.charges
      emit('perch', {kind: zip.kind, point: zip.target})
      zip = null; enter('perch'); facing = yaw; swings = 0
      if (quick) launch(yaw)
      return
    }
    vel.copy(a).multiplyScalar(zip.speed)
    facing += wrap(Math.atan2(-vel.x, -vel.z) - facing) * (1 - Math.exp(-dt * 16))
    travel(dt, hit => {
      if (d < 4.5) return
      if (hit.normal.y > .6 || zip.age < .3) { pos.addScaledVector(hit.normal, .05); vel.addScaledVector(hit.normal, 6); return }
      zip = null; startWall(hit, yaw, {x: 0, z: 1}); return false
    })
  }
  // Space on arrival turns the stop into a throw.
  function launch(yaw) {
    fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw))
    vel.copy(fwd).multiplyScalar(31 * rig.speed); vel.y = 15.5 * rig.jump
    pos.y += .05; launchWindow = 0; support = null; airTime = 0
    enter('air'); emit('launch')
  }
  function stepPerch(dt, yaw, input) {
    heading(yaw, input)
    launchWindow = Math.max(0, launchWindow - dt)
    vel.set(0, 0, 0)
    if (launchWindow > 0 && input.jumpEdge) return launch(yaw)
    facing += wrap(yaw - facing) * (1 - Math.exp(-dt * 5))
    if (input.jump && launchWindow <= 0) { charging = true; charge = Math.min(1, charge + dt / .62) }
    else if (charging) { const p = smoothstep(charge, .12, 1); charging = false; charge = 0; return jump(p, yaw, input) }
    if (input.swing && input.swingEdge) {
      vel.copy(fwd).multiplyScalar(9).setY(10); pending = .14; enter('air'); airTime = 0; pos.y += .04
      return emit('jump', {power: .2})
    }
    if (age > .24 && wish.lengthSq() > .2) {
      // Step off onto whatever is there, or simply off.
      const under = solids.ray(a.copy(pos).addScaledVector(UP, .5).addScaledVector(wish, .5), DOWN, 1.4, .1)
      if (under) enter('ground')
      else { vel.copy(wish).multiplyScalar(5).setY(3); enter('air'); airTime = 0 }
    }
  }
  function pull(yaw, pitch) {
    if (pulls <= 0 || pullDelay > 0 || state === 'zip' || state === 'strike') return false
    // Two lines straight ahead. There has to be something to throw them at.
    fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw)); chestAt()
    const ends = []
    for (const s of [-1, 1]) {
      let end = null
      // Level first. Above the roofs, a lower one will do.
      for (const slope of [.1 + Math.max(0, pitch) * .5, -.2, -.5]) {
        for (const spread of [.32, .55, .18, .85, 1.15]) {
          dir.set(-Math.sin(yaw - s * spread), slope, -Math.cos(yaw - s * spread)).normalize()
          const hit = solids.ray(chest, dir, 85, 0)
          if (hit && hit.distance > 5 && hit.solid?.kind !== 'ground') { end = hit.point; break }
        }
        if (end) break
      }
      ends.push(end)
    }
    if (!ends[0] && !ends[1]) { emit('miss'); return false }
    line = wall = null; support = null
    const speed = Math.min(Math.max(Math.hypot(vel.x, vel.z) + 13, 33), 58) * rig.speed
    vel.copy(fwd).multiplyScalar(speed); vel.y = clamp(6.5 + Math.max(0, pitch) * 15, 6.5, 18)
    pulls--; pullDelay = .32; airTime = .1; diving = false; throwDelay = Math.max(throwDelay, .22)
    pos.y += .02
    enter('air'); emit('pull', {ends, left: pulls})
    return true
  }
  // target: {position: Vector3, off}. Used by the Magpie watch.
  function startStrike(target) {
    if (strike || target.off) return false
    strike = {target, age: 0}
    line = wall = zip = null; support = null; diving = false
    enter('strike'); emit('hook', {point: target.position})
    return true
  }
  function stepStrike(dt) {
    strike.age += dt
    const t = strike.target
    if (t.off || strike.age > 1.8) { strike = null; enter('air'); airTime = 0; return }
    chestAt()
    a.subVectors(t.position, chest)
    const d = a.length()
    if (d < 1.9 + (t.radius || 0) + 68 * dt * .5) {
      a.multiplyScalar(1 / Math.max(d, .01))
      emit('strike', {target: t, direction: a.clone()})
      vel.set(a.x * 9, 14.5, a.z * 9)
      strike = null; pulls = rig.charges; enter('air'); airTime = 0
      return
    }
    vel.lerp(a.multiplyScalar(Math.min(68, 30 + strike.age * 130) / d), 1 - Math.exp(-dt * 18))
    facing += wrap(Math.atan2(-vel.x, -vel.z) - facing) * (1 - Math.exp(-dt * 18))
    travel(dt, hit => { pos.addScaledVector(hit.normal, .04) })
  }

  // ------------------------------------------------------------------ step

  function water() {
    if (pos.y > WATER - .35) return
    // The harbour is forgiving. The line catches and throws you back out.
    emit('splash', {speed: vel.length()})
    line = wall = zip = strike = null; diving = false; charging = false
    pos.y = WATER - .3
    vel.set(vel.x * .45, 19.5, vel.z * .45)
    // Straight up beside a quay is no help, so lean toward open water.
    enter('air'); airTime = 0; throwDelay = .1; pulls = rig.charges
  }

  function step(dt, yaw, input) {
    age += dt
    throwDelay -= dt; wallDelay -= dt; pullDelay -= dt; missDelay -= dt
    buffer = Math.max(0, buffer - dt)
    if (support && (state === 'ground' || state === 'perch')) support.carry(pos)
    if (state === 'swing') {
      if (input.jumpEdge) release(true)
      else if (!input.swing) release()
      else {
        stepLine(dt, yaw, input)
        if (state === 'swing') {
          const fall = -vel.y
          travel(dt, (hit, into) => {
            if (hit.normal.y > .6) {
              // Skim the street rather than ending a good line on it.
              if (fall < 26 && Math.hypot(vel.x, vel.z) > 12 && line) { line.goal = Math.max(4, line.goal - .5); vel.y = Math.max(vel.y, .6); emit('skim', {point: hit.point}); return }
              land(hit, fall); return false
            }
            if (hit.normal.y < -.6) return
            heading(yaw, input)
            // A graze slides past. Only a square hit, or steering in, climbs.
            if (into < 11 && wish.dot(hit.normal) > -.6) { vel.addScaledVector(hit.normal, into + 2.5); return }
            if (into > 4 && wallDelay <= 0) { emit('release', {clean: false, speed: vel.length(), hand: line.hand, anchor: line.anchor, length: line.length, bends: line.bends}); startWall(hit, yaw, input); return false }
          })
          if (state === 'swing') {
            const flat = Math.hypot(vel.x, vel.z)
            if (flat > 3) facing += wrap(Math.atan2(-vel.x, -vel.z) - facing) * (1 - Math.exp(-dt * 7))
          }
        }
      }
    } else if (state === 'ground') stepGround(dt, yaw, input)
    else if (state === 'air') { launchWindow = Math.max(0, launchWindow - dt); stepAir(dt, yaw, input) }
    else if (state === 'wall') stepWall(dt, yaw, input)
    else if (state === 'zip') stepZip(dt, yaw, input)
    else if (state === 'perch') stepPerch(dt, yaw, input)
    else if (state === 'strike') stepStrike(dt)
    water()
    // Overlaps only appear when something moves into the player.
    if (state !== 'zip') for (const m of solids.movers) {
      if (m.off || m.position.distanceToSquared(pos) > (m.reach + 3) ** 2) continue
      for (const y of SAMPLES) {
        a.copy(pos).addScaledVector(UP, y)
        delta.set(0, 0, 0)
        if (solids.separate(a, RADIUS * .92, delta)) pos.add(delta)
      }
      break
    }
    // The wind turns you round at the edge of the map.
    const ex = Math.abs(pos.x) - EDGE.x, en = EDGE.north - pos.z, es = pos.z - EDGE.south
    if (ex > 0) vel.x -= Math.sign(pos.x) * (20 + ex * 6) * dt
    if (en > 0) vel.z += (20 + en * 6) * dt
    if (es > 0) vel.z -= (20 + es * 6) * dt
    if (Math.max(ex, en, es) > 24) {
      pos.x = clamp(pos.x, -EDGE.x - 24, EDGE.x + 24); pos.z = clamp(pos.z, EDGE.north - 24, EDGE.south + 24)
      emit('edge')
    }
    const top = 92
    const speed = vel.length(); if (speed > top) vel.multiplyScalar(top / speed)
  }

  return {
    pos, vel, events, step, reset, release, startZip, pull, startStrike, findAnchor, chestAt, rig,
    get state() { return state }, get age() { return age }, get line() { return line }, get wall() { return wall },
    get zip() { return zip }, get diving() { return diving }, get facing() { return facing }, set facing(v) { facing = v },
    get charge() { return charging ? charge : 0 }, get rolled() { return rolled }, get pulls() { return pulls },
    get airTime() { return airTime }, get support() { return support }, get swings() { return swings }, get launchWindow() { return launchWindow },
    get tricking() { return tricking }, set tricking(v) { tricking = v }, set assist(v) { assist = v ? 1 : 0 },
    get grounded() { return state === 'ground' || state === 'perch' }, get wallEnergy() { return wallEnergy }
  }
}
