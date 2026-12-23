import assert from 'node:assert/strict'
import {Vector3 as V} from 'three'
import {createSolids} from '../src/solids.js'
import {makePlan, solidify} from '../src/plan.js'
import {ROUTES, layout, lanternSpots, HOOP} from '../src/routes.js'
import {makeHoist} from '../src/hoist.js'

const plan = makePlan(), solids = solidify(plan, createSolids())
const near = (p, r) => { let d = 99; solids.each(p.x - r, p.z - r, p.x + r, p.z + r, s => { if (s.thin) return; const x = Math.max(s.min.x - p.x, 0, p.x - s.max.x), y = Math.max(s.min.y - p.y, 0, p.y - s.max.y), z = Math.max(s.min.z - p.z, 0, p.z - s.max.z); d = Math.min(d, Math.hypot(x, y, z)) }); return d }
let bad = 0
for (const r of ROUTES) {
  const l = layout(r)
  for (const [i, h] of l.hoops.entries()) {
    const room = near(h.at, 12), before = i ? l.hoops[i - 1].at : l.from, d = new V().subVectors(h.at, before), len = d.length(), hit = solids.ray(before, d.normalize(), len, .4, false)
    if (room < 3.4 || (hit && hit.distance < len - 1)) { bad++; console.log(r.id, i, h.at.toArray().join(), 'room', room.toFixed(1), hit ? 'blocked at ' + hit.point.toArray().map(v => v.toFixed(0)) + ' ' + hit.solid.kind : '') }
  }
  console.log(r.id.padEnd(9), l.hoops.length, 'hoops', l.length.toFixed(0), 'm  gold', l.gold, 'silver', l.silver, 'bronze', l.bronze)
}
const spots = lanternSpots(plan)
assert.equal(spots.length, 24); for (const s of spots) assert(near(s.clone().setY(s.y + 1.3), 4) > .3, 'lantern inside a wall ' + s.toArray())
assert.equal(bad, 0, bad + ' hoops blocked')

const log = [], hoist = makeHoist({bank: b => log.push(b), lose: l => log.push(l)})
hoist.add('clean'); hoist.add('clean'); assert.equal(hoist.pending, 160); hoist.add('gybe'); assert.equal(hoist.pending, 560)
hoist.bank(); assert.equal(hoist.total, 560); assert.equal(log.length, 1); assert.equal(hoist.bank(), 0)
hoist.add('pull'); hoist.lose('tangle'); assert.equal(hoist.total, 560); hoist.add('pull'); hoist.tick(9); assert.equal(hoist.total, 610)
console.log('PASS routes')
