import {Vector3, Quaternion} from 'three'

// Every collision, every line anchor and every camera sweep reads from this
// one index. Fixed boxes sit in a 2D hash. Movers (gondolas, ships, the
// Collector) carry boxes in their own frame and are tested in local space.
const CELL = 32
const EPS = 1e-9
const key = (i, j) => (i + 512) * 1024 + (j + 512)

const cast = {t: 0, axis: 0, sign: 0}

// Ray against a box grown by r on every side. Returns the entry only, so a
// query that starts inside a grown box can always leave it.
function slab(min, max, ox, oy, oz, dx, dy, dz, r, limit) {
  let near = -Infinity, far = limit, axis = -1, sign = 0
  for (let k = 0; k < 3; k++) {
    const o = k === 0 ? ox : k === 1 ? oy : oz
    const d = k === 0 ? dx : k === 1 ? dy : dz
    const lo = (k === 0 ? min.x : k === 1 ? min.y : min.z) - r
    const hi = (k === 0 ? max.x : k === 1 ? max.y : max.z) + r
    if (Math.abs(d) < EPS) {
      if (o <= lo || o >= hi) return false
      continue
    }
    const inv = 1 / d
    let a = (lo - o) * inv, b = (hi - o) * inv, s = -1
    if (a > b) { const swap = a; a = b; b = swap; s = 1 }
    if (a > near) { near = a; axis = k; sign = s }
    if (b < far) far = b
    if (near > far) return false
  }
  if (axis < 0 || near < -1e-6 || near > limit) return false
  cast.t = Math.max(0, near); cast.axis = axis; cast.sign = sign
  return true
}

export function createSolids() {
  const cells = new Map(), all = [], movers = []
  let stamp = 0
  const lo = new Vector3(), ld = new Vector3(), tmp = new Vector3()

  function add(minX, minY, minZ, maxX, maxY, maxZ, info = {}) {
    const box = {
      min: new Vector3(minX, minY, minZ), max: new Vector3(maxX, maxY, maxZ),
      seen: 0, off: false, ...info
    }
    all.push(box)
    const i0 = Math.floor(minX / CELL), i1 = Math.floor(maxX / CELL)
    const j0 = Math.floor(minZ / CELL), j1 = Math.floor(maxZ / CELL)
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const k = key(i, j)
      let list = cells.get(k)
      if (!list) cells.set(k, list = [])
      list.push(box)
    }
    return box
  }

  // boxes: [{min,max}] in the mover's own frame.
  function addMover(boxes, info = {}) {
    let reach = 0
    for (const b of boxes) reach = Math.max(reach, b.min.length(), b.max.length(),
      Math.hypot(b.min.x, b.max.y, b.max.z), Math.hypot(b.max.x, b.max.y, b.min.z))
    const m = {
      boxes, reach, position: new Vector3(), quaternion: new Quaternion(),
      lastPosition: new Vector3(), lastQuaternion: new Quaternion(),
      inverse: new Quaternion(), off: false, ...info,
      // Call once per simulated step after writing position/quaternion.
      commit() { m.inverse.copy(m.quaternion).invert() },
      begin() { m.lastPosition.copy(m.position); m.lastQuaternion.copy(m.quaternion) },
      toLocal(p, out = new Vector3()) { return out.subVectors(p, m.position).applyQuaternion(m.inverse) },
      toWorld(p, out = new Vector3()) { return out.copy(p).applyQuaternion(m.quaternion).add(m.position) },
      // Carry a world point through the motion of the last step.
      carry(p) {
        tmp.subVectors(p, m.lastPosition).applyQuaternion(lq.copy(m.lastQuaternion).invert())
        return p.copy(tmp).applyQuaternion(m.quaternion).add(m.position)
      }
    }
    movers.push(m)
    return m
  }
  const lq = new Quaternion()

  function each(minX, minZ, maxX, maxZ, visit) {
    const id = ++stamp
    const i0 = Math.floor(minX / CELL), i1 = Math.floor(maxX / CELL)
    const j0 = Math.floor(minZ / CELL), j1 = Math.floor(maxZ / CELL)
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const list = cells.get(key(i, j))
      if (!list) continue
      for (let n = 0; n < list.length; n++) {
        const b = list[n]
        if (b.seen === id || b.off) continue
        b.seen = id
        visit(b)
      }
    }
  }

  // d must be a unit vector. moving=false skips movers.
  function ray(o, d, limit, r = 0, moving = true) {
    let best = limit, solid = null, axis = 0, sign = 0, mover = null
    // Walk the hash along long rays instead of visiting their whole bounds.
    const flat = Math.hypot(d.x, d.z)
    const steps = Math.max(1, Math.ceil(limit * flat / (CELL * 2)))
    const id = ++stamp
    for (let s = 0; s < steps; s++) {
      const a = limit * s / steps, b = limit * (s + 1) / steps
      if (a > best) break
      const ax = o.x + d.x * a, bx = o.x + d.x * b, az = o.z + d.z * a, bz = o.z + d.z * b
      const i0 = Math.floor((Math.min(ax, bx) - r) / CELL), i1 = Math.floor((Math.max(ax, bx) + r) / CELL)
      const j0 = Math.floor((Math.min(az, bz) - r) / CELL), j1 = Math.floor((Math.max(az, bz) + r) / CELL)
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const list = cells.get(key(i, j))
        if (!list) continue
        for (let n = 0; n < list.length; n++) {
          const box = list[n]
          if (box.seen === id || box.off) continue
          box.seen = id
          if (slab(box.min, box.max, o.x, o.y, o.z, d.x, d.y, d.z, r, best)) {
            best = cast.t; solid = box; axis = cast.axis; sign = cast.sign; mover = null
          }
        }
      }
    }
    if (moving) for (const m of movers) {
      if (m.off) continue
      const dist = tmp.subVectors(m.position, o)
      const along = Math.max(0, Math.min(best, dist.dot(d)))
      if (dist.addScaledVector(d, -along).lengthSq() > (m.reach + r) ** 2) continue
      lo.subVectors(o, m.position).applyQuaternion(m.inverse)
      ld.copy(d).applyQuaternion(m.inverse)
      for (const box of m.boxes) {
        if (box.off) continue
        if (slab(box.min, box.max, lo.x, lo.y, lo.z, ld.x, ld.y, ld.z, r, best)) {
          best = cast.t; solid = box; axis = cast.axis; sign = cast.sign; mover = m
        }
      }
    }
    if (!solid) return null
    const normal = new Vector3().setComponent(axis, sign)
    if (mover) normal.applyQuaternion(mover.quaternion)
    return {distance: best, point: new Vector3().copy(o).addScaledVector(d, best), normal, solid, mover}
  }

  // Closest boxes to a point, for picking somewhere to throw a line.
  function around(p, reach, visit) {
    each(p.x - reach, p.z - reach, p.x + reach, p.z + reach, visit)
  }

  // Push a sphere out of anything it overlaps. Used after a mover shoves the
  // player and as a guard against numerical creep in corners.
  function separate(p, r, out) {
    let moved = false
    const push = (box, m) => {
      const c = m ? m.toLocal(p, lo) : lo.copy(p)
      const px0 = c.x - (box.min.x - r), px1 = (box.max.x + r) - c.x
      const py0 = c.y - (box.min.y - r), py1 = (box.max.y + r) - c.y
      const pz0 = c.z - (box.min.z - r), pz1 = (box.max.z + r) - c.z
      const least = Math.min(px0, px1, py0, py1, pz0, pz1)
      if (least <= 1e-5) return
      ld.set(least === px0 ? -least : least === px1 ? least : 0,
        least === py0 ? -least : least === py1 ? least : 0,
        least === pz0 ? -least : least === pz1 ? least : 0)
      if (m) ld.applyQuaternion(m.quaternion)
      p.add(ld); out?.add(ld); moved = true
    }
    each(p.x - r, p.z - r, p.x + r, p.z + r, b => push(b, null))
    for (const m of movers) {
      if (m.off || m.position.distanceToSquared(p) > (m.reach + r) ** 2) continue
      for (const b of m.boxes) if (!b.off) push(b, m)
    }
    return moved
  }

  return {add, addMover, ray, around, each, separate, all, movers}
}
