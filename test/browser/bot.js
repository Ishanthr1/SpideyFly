// Injected into the page by the browser tests. Plays with the same inputs a
// person has: a view direction, a stick, and buttons.
window.bot = {
  // Hold a line while low or falling, let go on the rise, aim at `goal()`.
  chase(goal, seconds, done) {
    const P = window.pilot, b = P.body, start = performance.now(); let t = 0, pulls = 0, stuck = 0, hooks = 0, since = 0, was = null
    while (t < seconds && !done()) {
      const g = goal(); if (g && (!was || was.distanceToSquared(g) > 1)) { was = g.clone(); since = t }
      if (!g) { P.run(1 / 60, {}, false); t += 1 / 60; continue }
      const dx = g.x - b.pos.x, dz = g.z - b.pos.z, dy = g.y - b.pos.y - 1.1, flat = Math.hypot(dx, dz), yaw = Math.atan2(-dx, -dz)
      P.rigging.yaw = yaw; P.rigging.pitch = Math.atan2(dy, flat) * .6
      const i = {x: 0, z: 1, swing: false, swingEdge: false, dive: false, jump: false, jumpEdge: false}, l = b.line, late = flat / Math.max(8, Math.hypot(b.vel.x, b.vel.z)), arrive = b.pos.y + 1.1 + b.vel.y * late - 13 * late * late
      if (b.state === 'swing') { const ahead = -((l.pivot.x - b.pos.x) * l.course.x + (l.pivot.z - b.pos.z) * l.course.z), a = Math.atan2(ahead, Math.max(.1, l.pivot.y - b.pos.y)); i.swing = !(b.vel.y > 2 && (a > .66 || (a > .2 && arrive > g.y - 1))) }
      else if (b.state === 'air') { i.swing = arrive < g.y - 3 && b.vel.y < 8; if (arrive > g.y + 9 && dy < -12) i.dive = true; if (b.pulls > 0 && b.vel.length() < 25 && dy < 8 && t > pulls) { i.pullEdge = true; pulls = t + 1 } }
      else if (b.state === 'ground' || b.state === 'perch') { i.jump = true; if (++stuck % 40 > 30) i.jump = false }
      else if (b.state === 'wall') { if (b.age > .5) i.jumpEdge = i.jump = true }
      // Two seconds late for a hoop above us: hook a perch on the way, launch off it.
      if (t - since > 2 && t > hooks && P.hook && !P.hook.foe && P.hook.k.y > b.pos.y + 2 && Math.hypot(P.hook.k.x - g.x, P.hook.k.z - g.z) < flat + 12 && (b.state === 'air' || b.state === 'swing')) { i.hookEdge = i.hook = true; i.swing = false; hooks = t + 2.5 }
      if (b.state === 'zip' && b.zip && b.pos.distanceTo(b.zip.target) < 4 || b.state === 'perch') i.jump = i.jumpEdge = true
      P.run(1 / 60, i, false); t += 1 / 60
    }
    return {t, wall: performance.now() - start}
  }
}
