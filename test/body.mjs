import assert from 'node:assert/strict'
import {Vector3 as V} from 'three'
import {createSolids} from '../src/solids.js'
import {makePlan, solidify, SHORE, WATER} from '../src/plan.js'
import {createBody} from '../src/body.js'

const plan = makePlan(), solids = solidify(plan, createSolids())
const idle = () => ({x: 0, z: 0, jump: false, jumpEdge: false, swing: false, swingEdge: false, dive: false, sprint: false, sprintHeld: false})
const body = createBody(solids)
const run = (seconds, yaw, input, rate = 120, each) => {
  const n = Math.round(seconds * rate)
  for (let i = 0; i < n; i++) {
    body.step(1 / rate, typeof yaw === 'function' ? yaw() : yaw, typeof input === 'function' ? input(i / rate) : input)
    each?.(i / rate)
  }
}
const clear = (p, note) => {
  for (const y of [.4, .95, 1.5]) solids.each(p.x, p.z, p.x, p.z, s => {
    const q = p.y + y
    assert(!(p.x > s.min.x + .05 && p.x < s.max.x - .05 && q > s.min.y + .05 && q < s.max.y - .05 && p.z > s.min.z + .05 && p.z < s.max.z - .05), 'inside a solid ' + note + ' ' + p.toArray())
  })
}

// Drop onto a street and settle.
body.reset(new V(91, 6, 300)); run(2, 0, idle())
assert.equal(body.state, 'ground'); assert(Math.abs(body.pos.y) < .05, 'rests on the street ' + body.pos.y)

// Sprint speed is the same at 60 and 240 Hz.
const dist = []
for (const rate of [60, 240]) {
  body.reset(new V(91, .1, 330)); run(.4, 0, idle(), rate)
  const z = body.pos.z
  run(2, 0, {...idle(), z: 1, sprint: true, sprintHeld: true}, rate); dist.push(z - body.pos.z)
}
assert(Math.abs(dist[0] - dist[1]) < .5 && dist[0] > 20, 'sprint ' + dist)

// Swing up an avenue holding one button. Gain distance, stay out of walls.
body.reset(new V(91, 38, 330)); body.vel.set(0, 0, -14)
let low = 99, top = 0, throws = 0, clean = 0
run(16, 0, {...idle(), z: 1, swing: true}, 120, () => {
  for (const e of body.events.splice(0)) { if (e.type === 'throw') throws++; if (e.type === 'release' && e.clean) clean++ }
  low = Math.min(low, body.pos.y); top = Math.max(top, body.vel.length()); clear(body.pos, 'avenue')
})
console.log('avenue', {z: +body.pos.z.toFixed(0), throws, clean, low: +low.toFixed(1), top: +top.toFixed(1), state: body.state, y: +body.pos.y.toFixed(1)})
assert(throws >= 5 && body.pos.z < -40, 'held line makes progress')

// Letting go near the top of the arc is rewarded.
body.reset(new V(-91, 40, 330)); body.vel.set(0, 0, -16)
let good = 0, best = 0
run(16, 0, () => {
  const l = body.line
  let hold = true
  if (l) {
    const dz = l.anchor.z - body.pos.z, dy = l.anchor.y - body.pos.y - 1.15
    if (body.vel.y > 2 && Math.atan2(dz, dy) > .7) hold = false
  }
  return {...idle(), z: 1, swing: hold}
}, 120, () => { for (const e of body.events.splice(0)) if (e.type === 'release' && e.clean) good++; best = Math.max(best, body.vel.length()); clear(body.pos, 'timed') })
console.log('timed', {z: +body.pos.z.toFixed(0), good, best: +best.toFixed(1)})
assert(good >= 3 && best > 38, 'timed release builds speed')

// Run at a wall: climb it and arrive on the roof.
const target = plan.buildings.find(b => b.x > 30 && b.h > 18 && b.h < 30 && b.z > 100 && b.tops.length === 1)
body.reset(new V(target.x, .1, target.z + target.d / 2 + 9)); run(.3, 0, idle())
let peak = 0
run(3.6, 0, {...idle(), z: 1, sprint: true, sprintHeld: true}, 120, () => { peak = Math.max(peak, body.pos.y); clear(body.pos, 'wall') })
console.log('wall', {height: target.h, peak: +peak.toFixed(1), state: body.state})
assert(peak > target.h - 1, 'climbs a six-storey wall')

// Zip to a crane tip from the quay, then launch.
const tip = plan.perches.find(p => p.kind === 'boom')
body.reset(new V(tip.x - 30, 40, tip.z - 20))
assert(body.startZip({point: new V(tip.x, tip.y, tip.z), kind: 'boom'}))
run(1.6, 0, idle())
assert.equal(body.state, 'perch'); assert(body.pos.distanceTo(new V(tip.x, tip.y, tip.z)) < .3)
body.startZip({point: new V(tip.x, tip.y, tip.z - 31)})

// Water always returns the player to the air.
body.reset(new V(0, 30, SHORE + 90)); run(3, 0, idle())
assert(body.pos.y > WATER - 1)

// Random play from random perches. Nothing may tunnel or produce a NaN.
let seed = 5; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647
for (let k = 0; k < 60; k++) {
  const p = plan.perches[Math.floor(rnd() * plan.perches.length)]
  body.reset(new V(p.x, p.y + .5, p.z)); body.vel.set(rnd() * 60 - 30, rnd() * 20, rnd() * 60 - 30)
  let yaw = rnd() * 6, input = idle(), until = 0
  run(6, () => yaw, t => {
    if (t >= until) { until = t + rnd() * .8; yaw += rnd() * 2 - 1; input = {x: Math.round(rnd() * 2 - 1), z: rnd() < .8 ? 1 : 0, swing: rnd() < .6, swingEdge: rnd() < .3, jump: rnd() < .2, jumpEdge: rnd() < .1, dive: rnd() < .15, sprint: rnd() < .5, sprintHeld: rnd() < .3}; if (rnd() < .15) body.pull(yaw, 0) }
    return input
  }, 90, () => { assert(Number.isFinite(body.pos.x + body.pos.y + body.vel.length()), 'finite'); clear(body.pos, 'random ' + k) })
}
console.log('PASS body')
