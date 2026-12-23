import {Vector3} from 'three'
import {clamp, damp, dampAngle, smoothstep, wrap} from './util.js'

// The camera. It hangs behind and a little above Tern on a boom that a wall
// can shorten but never lengthen, leans with the swing, and widens with speed.
const V = Vector3
export function makeRigging(camera, solids) {
  const focus = new V(), want = new V(), back = new V(), side = new V(), up = new V(0, 1, 0), eye = new V(), look = new V(), drift = new V()
  let yaw = 0, pitch = -.12, boom = 5.4, clear = 5.4, fov = 62, roll = 0, shake = 0, still = 9, fresh = true, kick = 0, shoulder = .5
  function update(dt, body, input, options = {}) {
    yaw = wrap(yaw - input.lookX); pitch = clamp(pitch - input.lookY, -1.38, 1.22)
    still = Math.abs(input.lookX) + Math.abs(input.lookY) > .0004 ? 0 : still + dt
    const v = body.vel, flat = Math.hypot(v.x, v.z), speed = v.length()
    // With the hands off the mouse the view eases round to where you are going.
    const lazy = options.follow ?? 1
    if (still > .55 && flat > 9 && body.state !== 'ground' && lazy) {
      const k = lazy * smoothstep(still, .55, 1.6) * (options.touch ? 1.7 : 1), off = wrap(Math.atan2(-v.x, -v.z) - yaw)
      if (Math.abs(off) < 2.4) yaw = wrap(yaw + off * (1 - Math.exp(-dt * .9 * k)))
      pitch = damp(pitch, body.diving ? -.75 : clamp(-.13 + v.y * .008, -.5, .22), .7 * k, dt)
    }
    // Pull the focus ahead a touch, and let height lag so arcs feel tall.
    want.copy(body.pos); want.y += 1.62
    if (fresh) focus.copy(want)
    focus.x = damp(focus.x, want.x, 26, dt); focus.z = damp(focus.z, want.z, 26, dt); focus.y = damp(focus.y, want.y, 17, dt)
    // Damping falls behind at speed. Cap how far.
    drift.subVectors(focus, want); if (drift.length() > 1.6) focus.copy(want).add(drift.setLength(1.6))
    const quick = smoothstep(speed, 14, 58), base = (options.distance ?? 4.7) + quick * 1.6 + (body.state === 'perch' ? .7 : 0)
    boom = fresh ? base : damp(boom, base, 3.2, dt)
    const cp = Math.cos(pitch), sp = Math.sin(pitch)
    back.set(Math.sin(yaw) * cp, -sp, Math.cos(yaw) * cp); side.set(Math.cos(yaw), 0, -Math.sin(yaw))
    const lean = body.state === 'swing' && body.line ? clamp(((body.line.pivot.x - body.pos.x) * side.x + (body.line.pivot.z - body.pos.z) * side.z) / 30, -1, 1) : 0
    roll = damp(roll, -lean * .075 - input.x * .012 * quick, 3.4, dt)
    shoulder = damp(shoulder, -lean * .55, 2.2, dt)
    look.copy(focus).addScaledVector(side, shoulder).addScaledVector(up, .28 + .2 * quick)
    const hit = solids.ray(focus, eye.subVectors(look, focus).normalize(), look.distanceTo(focus) + .3, .22)
    if (hit) look.copy(focus)
    const wall = solids.ray(look, back, boom + .2, .28)
    const room = wall ? Math.max(.7, wall.distance - .06) : boom
    clear = room < clear ? room : damp(clear, room, 5, dt); if (fresh) clear = room
    camera.position.copy(look).addScaledVector(back, clear)
    camera.rotation.set(pitch, yaw, 0, 'YXZ')
    shake = Math.max(0, shake - dt * 2.4); kick = damp(kick, 0, 7, dt)
    const s = shake * shake * (options.shake ?? 1), t = performance.now() * .001
    camera.rotation.x += Math.sin(t * 47) * .022 * s - kick * .05; camera.rotation.y += Math.sin(t * 39 + 2) * .020 * s; camera.rotation.z = roll + Math.sin(t * 43 + 4) * .024 * s
    const wide = (options.fov ?? 64) + quick * 17 + (body.diving ? 5 : 0) + (body.state === 'zip' ? 9 : 0)
    fov = fresh ? wide : damp(fov, wide, 4, dt)
    camera.fov = Math.min(112, fov + kick * 6); camera.updateProjectionMatrix(); camera.updateMatrixWorld()
    fresh = false
    return quick
  }
  return {update, focus, shake(v) { shake = Math.min(1, Math.max(shake, v)) }, kick(v) { kick = Math.min(1.4, kick + v) }, snap(y, p = -.1) { fresh = true; if (y !== undefined) yaw = y; pitch = p; still = 0 },
    get yaw() { return yaw }, set yaw(v) { yaw = v }, get pitch() { return pitch }, set pitch(v) { pitch = v }, get quick() { return clear }}
}
