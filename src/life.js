import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {surface, light} from './look.js'
import {BLOCK, CANAL, WATER, X0, PITCH, COLS, ROWS, SHORE} from './plan.js'
import {rng, clamp, damp, TAU, smoothstep, lerp} from './util.js'

// Everything in Merrow that moves by itself: traffic, people, cable cars,
// boats and gulls. Vehicles are movers in the collision index, so you can land
// on a taxi, ride a gondola, or throw a line at one.
const V = T.Vector3
const tag = (g, part) => { g = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k); g.setAttribute('aPart', new T.BufferAttribute(new Float32Array(g.attributes.position.count).fill(part), 1)); return g }
const block = (w, h, d, x, y, z, part) => tag(new T.BoxGeometry(w, h, d).translate(x, y, z), part)
// A side profile pushed out to a width, with rounded shoulders.
const profile = (points, width, bevel, part) => {
  const s = new T.Shape(points.map(([z, y]) => new T.Vector2(z, y)))
  const g = new T.ExtrudeGeometry(s, {depth: width - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * .7, bevelOffset: -bevel * .7, bevelSegments: 2, curveSegments: 4})
  return tag(g.translate(0, 0, -(width - bevel * 2) / 2).rotateY(Math.PI / 2), part)
}
const wheel = (r, w, x, y, z) => tag(new T.CylinderGeometry(r, r, w, 14).rotateZ(Math.PI / 2).translate(x, y, z), 2)
const PAINT = 0, GLASS = 1, DARK = 2, HEAD = 3, TAIL = 4, PALE = 5

function vehicle(kind) {
  const list = []
  if (kind === 'car') {
    list.push(profile([[-2.05, .34], [-2.12, .74], [-1.9, .92], [1.95, .96], [2.1, .8], [2.08, .34]], 1.78, .14, PAINT), profile([[-.95, .9], [-.42, 1.44], [1.2, 1.46], [1.78, .92]], 1.5, .12, GLASS), profile([[-.40, 1.42], [-.30, 1.5], [1.1, 1.5], [1.2, 1.42]], 1.42, .06, PAINT))
    for (const x of [-.82, .82]) for (const z of [-1.3, 1.3]) list.push(wheel(.33, .24, x, .33, z))
    for (const x of [-.6, .6]) list.push(block(.4, .14, .06, x, .7, -2.12, HEAD), block(.42, .13, .06, x, .76, 2.09, TAIL))
  } else if (kind === 'van') {
    list.push(profile([[-2.5, .4], [-2.56, 1.0], [-1.9, 1.35], [-1.35, 2.2], [2.5, 2.24], [2.54, .4]], 1.98, .12, PAINT), profile([[-1.98, 1.36], [-1.45, 2.06], [-.9, 2.06], [-.9, 1.36]], 2.02, .05, GLASS))
    for (const x of [-.9, .9]) for (const z of [-1.6, 1.6]) list.push(wheel(.38, .26, x, .38, z))
    for (const x of [-.7, .7]) list.push(block(.36, .18, .06, x, .84, -2.57, HEAD), block(.16, .5, .06, x * 1.24, 1.0, 2.55, TAIL))
    list.push(block(1.9, .18, .1, 0, .48, -2.55, DARK))
  } else { // tram-bus with a cream roof
    list.push(profile([[-5.2, .42], [-5.3, 1.1], [-5.1, 2.9], [5.1, 2.9], [5.25, .42]], 2.44, .14, PAINT), block(2.48, .92, 9.7, 0, 2.05, .1, GLASS), profile([[-5.0, 2.85], [-4.8, 3.12], [4.8, 3.12], [5.0, 2.85]], 2.3, .1, PALE), block(2.1, 1.0, .08, 0, 2.05, -5.28, GLASS))
    for (const x of [-1.1, 1.1]) for (const z of [-3.4, 3.2]) list.push(wheel(.46, .3, x, .46, z))
    for (const x of [-.85, .85]) list.push(block(.34, .2, .06, x, .86, -5.3, HEAD), block(.3, .2, .06, x, .9, 5.26, TAIL))
  }
  return mergeGeometries(list)
}
const bodywork = (name, extra = '') => surface({metalness: 0}, {
  name, vertexHead: 'attribute float aPart;flat varying float vPart;varying vec3 vB;', vertex: 'vPart=aPart;vB=position;', head: 'flat varying float vPart;varying vec3 vB;',
  color: `diffuseColor.rgb=vPart<.5?diffuseColor.rgb:vPart<1.5?vec3(.03,.045,.055):vPart<2.5?vec3(.025):vPart<4.5?vec3(.8):vec3(.86,.80,.68);${extra}`,
  rough: 'roughnessFactor=vPart<.5?.34:vPart<1.5?.08:.7;',
  emissive: `if(vPart>2.5&&vPart<3.5)totalEmissiveRadiance+=vec3(1.,.86,.6)*mix(.15,7.,uNight);else if(vPart>3.5&&vPart<4.5)totalEmissiveRadiance+=vec3(1.,.05,.03)*mix(.12,3.2,uNight);
    if(vPart>.5&&vPart<1.5)totalEmissiveRadiance+=vec3(1.,.72,.42)*uNight*.10;`
})

export function makeLife(scene, plan, solids) {
  const random = rng(4242), m = new T.Matrix4(), q = new T.Quaternion(), p = new V(), one = new V(1, 1, 1), c = new T.Color(), UP = new V(0, 1, 0)

  // -------------------------------------------------------------- traffic
  const lanes = []
  const pushLane = (axis, at, dir, from, to) => lanes.push({axis, at, dir, from, to, cars: []})
  for (const s of [-1, 1]) for (let i = 0; i < COLS - 1; i++) {
    const x = s * (X0 + i * PITCH + BLOCK + 10), park = x > plan.park.x0 && x < plan.park.x1
    for (const [dx, dir] of [[2.45, -1], [7, -1], [-2.45, 1], [-7, 1]]) {
      if (park) { pushLane('z', x + dx, dir, -545, plan.park.z0 - 14); pushLane('z', x + dx, dir, plan.park.z1 + 14, 412) } else pushLane('z', x + dx, dir, -545, 412)
    }
  }
  const road = [334, 262, 118, 46, -98, -170, -314, -386]
  for (let r = 0; r < ROWS; r++) {
    const z = -520 + r * PITCH + BLOCK + 10
    for (const [dz, dir] of [[2.45, 1], [-2.45, -1]]) {
      if (road.includes(z) && !(z > plan.park.z0 && z < plan.park.z1)) pushLane('x', z + dz, dir, -538, 538)
      else { pushLane('x', z + dz, dir, 30, 538); pushLane('x', z + dz, dir, -538, z > plan.park.z0 && z < plan.park.z1 ? plan.park.x0 - 14 : -30) }
    }
  }
  const PAINTS = [0xe9e3d4, 0xf0c063, 0xd9563f, 0x2f6f73, 0x24303b, 0x8fb7c4, 0xb9b4a8, 0x3b4f8f, 0xd98b6a, 0x567d5f]
  const kinds = {car: {n: 0, len: 4.3, h: 1.5, w: 1.8, g: vehicle('car')}, van: {n: 0, len: 5.2, h: 2.26, w: 2, g: vehicle('van')}, bus: {n: 0, len: 10.6, h: 3.14, w: 2.5, g: vehicle('bus')}}
  const cars = []
  for (const l of lanes) {
    const n = Math.round((l.to - l.from) / 118 * (l.axis === 'z' ? 1 : .8))
    for (let i = 0; i < n; i++) {
      const roll = random(), kind = roll < .72 ? 'car' : roll < .92 ? 'van' : l.axis === 'z' ? 'bus' : 'car', k = kinds[kind]
      const car = {kind, k, slot: k.n++, lane: l, s: l.from + (i + random() * .6) * (l.to - l.from) / n, v: 9, top: random.range(8.5, 13), color: kind === 'bus' ? 0xc23b2a : random.pick(PAINTS), sink: 0, sinkRate: 0,
        mover: solids.addMover([{min: new V(-k.w / 2, .3, -k.len / 2), max: new V(k.w / 2, k.h * (kind === 'car' ? .66 : 1), k.len / 2), kind: 'car'}, ...(kind === 'car' ? [{min: new V(-.72, .9, -.5), max: new V(.72, 1.5, 1.3), kind: 'car'}] : [])], {noLine: true, off: true, kind: 'car'})}
      l.cars.push(car); cars.push(car)
    }
  }
  const paint = bodywork('traffic')
  for (const k of Object.values(kinds)) { k.mesh = new T.InstancedMesh(k.g, paint, k.n); k.mesh.castShadow = k.mesh.receiveShadow = true; k.mesh.frustumCulled = false; scene.add(k.mesh) }
  for (const car of cars) car.k.mesh.setColorAt(car.slot, c.set(car.color))
  const crossings = {z: Array.from({length: ROWS}, (_, r) => -520 + r * PITCH + BLOCK + 10), x: Array.from({length: COLS - 1}, (_, i) => X0 + i * PITCH + BLOCK + 10).flatMap(x => [x, -x])}
  let clock = 0
  function drive(dt, focus) {
    clock += dt
    const phase = clock % 26, greenNS = phase < 11.5, greenEW = phase > 13 && phase < 24.5
    for (const l of lanes) {
      const green = l.axis === 'z' ? greenNS : greenEW, stops = l.axis === 'z' ? crossings.z : crossings.x
      for (let i = 0; i < l.cars.length; i++) {
        const car = l.cars[i], span = l.to - l.from
        let room = 60
        for (const o of l.cars) if (o !== car) { const gap = ((o.s - car.s) * l.dir % span + span) % span; if (gap > .01) room = Math.min(room, gap - (o.k.len + car.k.len) / 2 - 1.6) }
        if (!green) for (const at of stops) { const gap = (at - car.s) * l.dir - 14.5 - car.k.len / 2; if (gap > -1.5 && gap < room) room = gap }
        // Drivers brake for someone standing in the road.
        const ax = l.axis === 'z' ? focus.x - l.at : focus.z - l.at, along = ((l.axis === 'z' ? focus.z : focus.x) - car.s) * l.dir
        if (focus.y < 1.6 && Math.abs(ax) < 1.5 && along > 0 && along < 16) room = Math.min(room, along - car.k.len / 2 - 1.4)
        const want = clamp(room * .9, 0, car.top)
        car.v = want < car.v ? Math.max(want, car.v - 13 * dt) : Math.min(want, car.v + 3.4 * dt)
        car.s += car.v * l.dir * dt
        if (car.s > l.to) car.s -= span; if (car.s < l.from) car.s += span
        const mv = car.mover, near = l.axis === 'z' ? Math.hypot(l.at - focus.x, car.s - focus.z) : Math.hypot(car.s - focus.x, l.at - focus.z)
        car.sinkRate += (-car.sink * 240 - car.sinkRate * 15) * dt; car.sink = clamp(car.sink + car.sinkRate * dt, -.05, .16)
        mv.begin()
        if (l.axis === 'z') mv.position.set(l.at, -car.sink, car.s); else mv.position.set(car.s, .55 * (Math.abs(car.s) < CANAL + 1 ? 1 : Math.max(0, 1 - (Math.abs(car.s) - CANAL - 1) / 5)) - car.sink, l.at)
        mv.quaternion.setFromAxisAngle(UP, l.axis === 'z' ? (l.dir < 0 ? 0 : Math.PI) : l.dir > 0 ? -Math.PI / 2 : Math.PI / 2)
        mv.commit(); if (mv.off) mv.begin()
        mv.off = near > 60; mv.car = car
        // Fade out at the ends of a road by shrinking, far from view.
        const end = Math.min(car.s - l.from, l.to - car.s)
        car.scale = smoothstep(end, 0, 6)
      }
    }
  }
  function drawCars() { for (const car of cars) car.k.mesh.setMatrixAt(car.slot, m.compose(car.mover.position, car.mover.quaternion, one.setScalar(Math.max(.001, car.scale)))); one.set(1, 1, 1); for (const k of Object.values(kinds)) k.mesh.instanceMatrix.needsUpdate = true }

  // ----------------------------------------------------------- cable cars
  const track = plan.tram.map(([x, y, z]) => new V(x, y + 1, z)), legs = track.map((a, i) => { const b = track[(i + 1) % track.length], l = Math.hypot(b.x - a.x, b.z - a.z); return {a, b, l, nx: -(b.z - a.z) / l, nz: (b.x - a.x) / l} })
  const loop = legs.reduce((s, l) => s + l.l, 0)
  const cabinGeo = mergeGeometries([
    profile([[-1.75, .1], [-1.95, .7], [-1.75, 2.4], [1.75, 2.4], [1.95, .7], [1.75, .1]], 2.3, .2, PAINT), block(2.34, .95, 2.9, 0, 1.55, 0, GLASS), block(1.7, .95, 3.7, 0, 1.55, 0, GLASS),
    profile([[-1.8, 2.36], [-1.4, 2.62], [1.4, 2.62], [1.8, 2.36]], 2.2, .1, PALE), block(.14, 2.3, .14, 0, 3.6, 0, DARK), block(.22, .3, 1.3, 0, 4.72, 0, DARK), block(2.5, .1, 4.1, 0, .06, 0, DARK)])
  const cabins = [], COLORS = [0xd8432f, 0xf0b93a, 0x2f7f86, 0xe9e3d4]
  for (let i = 0; i < 26; i++) cabins.push({s: i / 26 * loop * (i % 2 ? 1 : 1), side: i % 2 ? 1 : -1, swing: 0, swingRate: 0, mover: solids.addMover([{min: new V(-1.15, 0, -1.95), max: new V(1.15, 2.6, 1.95), kind: 'cabin'}], {kind: 'cabin'})})
  const cabinMesh = new T.InstancedMesh(cabinGeo, bodywork('cabin'), cabins.length); cabinMesh.castShadow = cabinMesh.receiveShadow = true; cabinMesh.frustumCulled = false; scene.add(cabinMesh)
  cabins.forEach((x, i) => cabinMesh.setColorAt(i, c.set(COLORS[i % 4])))
  const dir = new V(), roll = new T.Quaternion()
  function ride(dt) {
    for (const x of cabins) {
      x.s = (x.s + 5.2 * x.side * dt + loop) % loop
      let s = x.s, i = 0; while (s > legs[i].l) { s -= legs[i].l; i = (i + 1) % legs.length }
      const l = legs[i], t = s / l.l, prev = legs[(i + legs.length - 1) % legs.length], next = legs[(i + 1) % legs.length]
      // Turn through the corner over a few metres either side of a pylon.
      const k0 = Math.max(0, 1 - s / 12) * .5, k1 = Math.max(0, 1 - (l.l - s) / 12) * .5
      const nx = l.nx * (1 - k0 - k1) + prev.nx * k0 + next.nx * k1, nz = l.nz * (1 - k0 - k1) + prev.nz * k0 + next.nz * k1, n = Math.hypot(nx, nz) || 1
      x.swingRate += (-x.swing * 7 - x.swingRate * .9) * dt; x.swing += x.swingRate * dt
      const y = lerp(l.a.y, l.b.y, t) - 8.8 * t * (1 - t) - 4.86
      x.mover.begin()
      x.mover.position.set(lerp(l.a.x, l.b.x, t) + nx / n * 3.2 * x.side + Math.cos(0) * 0, y, lerp(l.a.z, l.b.z, t) + nz / n * 3.2 * x.side)
      dir.set(nz / n, 0, -nx / n).multiplyScalar(x.side)
      x.mover.quaternion.setFromAxisAngle(UP, Math.atan2(-dir.x, -dir.z)).multiply(roll.setFromAxisAngle(dir.set(0, 0, 1), x.swing))
      x.mover.commit()
    }
  }

  // ---------------------------------------------------------------- boats
  const barge = mergeGeometries([profile([[-7, 0], [-8.2, 1.5], [-6.6, 1.2], [6.6, 1.2], [7.4, 1.4], [7, 0]], 3.1, .3, PAINT), block(2.3, .95, 8.6, 0, 1.62, 1, PALE), block(2.34, .4, 7.8, 0, 1.68, 1, GLASS), block(2.5, .1, 8.9, 0, 2.12, 1, DARK), block(.5, .5, .06, 0, 1.1, -7.6, HEAD)])
  const boats = Array.from({length: 7}, (_, i) => ({s: -520 + i * 131, side: i % 2 ? 1 : -1, bob: random() * 9, mover: solids.addMover([{min: new V(-1.5, 0, -7.4), max: new V(1.5, 1.25, 7), kind: 'boat'}, {min: new V(-1.2, 1.2, -3.4), max: new V(1.2, 2.17, 5.4), kind: 'boat'}], {noLine: true, kind: 'boat'})}))
  const boatMesh = new T.InstancedMesh(barge, bodywork('barge'), boats.length); boatMesh.castShadow = boatMesh.receiveShadow = true; boatMesh.frustumCulled = false; scene.add(boatMesh)
  boats.forEach((b, i) => boatMesh.setColorAt(i, c.set([0x2f6f73, 0xb8432f, 0x3b4f8f, 0x567d5f][i % 4])))
  const ferryGeo = mergeGeometries([profile([[-19, 0], [-23, 4.4], [-18, 3.6], [19, 3.6], [21, 4.2], [20, 0]], 9.4, .6, PAINT), block(8.2, 2.7, 26, 0, 4.9, 2, PALE), block(8.3, 1.1, 24.6, 0, 5.1, 2, GLASS), block(6.8, 2.3, 9, 0, 7.4, -5, PALE), block(6.9, 1, 8.4, 0, 7.6, -5, GLASS), block(8.7, .24, 27, 0, 6.3, 2, DARK), block(7.2, .24, 9.6, 0, 8.6, -5, DARK), tag(new T.CylinderGeometry(1.15, 1.3, 4.4, 18).translate(0, 8.6, 6), PAINT), block(.18, 7, .18, 0, 11.4, -5, DARK), block(1, .5, .1, -2, 2.9, -20, HEAD), block(1, .5, .1, 2, 2.9, -20, HEAD)])
  const ferryMesh = new T.Mesh(ferryGeo, bodywork('ferry')); ferryMesh.material.color.set(0x2f6f73); ferryMesh.castShadow = ferryMesh.receiveShadow = true; ferryMesh.frustumCulled = false; scene.add(ferryMesh)
  const ferry = solids.addMover([{min: new V(-4.7, 0, -20), max: new V(4.7, 3.7, 20)}, {min: new V(-4.3, 3.6, -11), max: new V(4.3, 6.45, 15.4)}, {min: new V(-3.6, 6.4, -9.8), max: new V(3.6, 8.75, -.2)}, {min: new V(-1.2, 6.4, 4.8), max: new V(1.2, 10.8, 7.2)}, {min: new V(-.3, 8.6, -5.3), max: new V(.3, 14.9, -4.7)}], {kind: 'ferry'})
  function sail(dt, time) {
    for (const b of boats) {
      b.s += 3 * b.side * dt; if (b.s > 404) b.s = -545; if (b.s < -545) b.s = 404
      b.mover.begin(); b.mover.position.set(-b.side * 6.4, WATER - .35 + Math.sin(time * 1.1 + b.bob) * .06, b.s); b.mover.quaternion.setFromAxisAngle(UP, b.side > 0 ? Math.PI : 0); b.mover.commit()
    }
    const a = time * .021, x = 60 + Math.cos(a) * 300, z = 572 + Math.sin(a) * 27
    ferry.begin(); ferry.position.set(x, WATER - .9 + Math.sin(time * .8) * .12, z); ferry.quaternion.setFromAxisAngle(UP, Math.atan2(Math.sin(a) * 300, -Math.cos(a) * 27)).multiply(roll.setFromAxisAngle(dir.set(0, 0, 1), Math.sin(time * .6) * .012)); ferry.commit()
    ferryMesh.position.copy(ferry.position); ferryMesh.quaternion.copy(ferry.quaternion)
  }

  // --------------------------------------------------------------- people
  const PEOPLE = 190
  const human = mergeGeometries([
    tag(new T.CapsuleGeometry(.165, .40, 3, 8).scale(1.12, 1, .78).translate(0, 1.16, 0), 0), tag(new T.SphereGeometry(.115, 10, 8).scale(.9, 1.1, 1).translate(0, 1.64, 0), 3),
    tag(new T.SphereGeometry(.122, 10, 6, 0, TAU, 0, 1.7).scale(.95, 1.1, 1.05).translate(0, 1.665, .012), 4),
    ...[-1, 1].flatMap(s => [tag(new T.CapsuleGeometry(.075, .66, 2, 7).translate(s * .095, .45, 0), s < 0 ? 1 : 2), tag(new T.CapsuleGeometry(.05, .48, 2, 6).translate(s * .235, 1.13, 0), s < 0 ? 5 : 6)])])
  human.setAttribute('iCoat', new T.InstancedBufferAttribute(new Float32Array(PEOPLE * 3), 3)); human.setAttribute('iStep', new T.InstancedBufferAttribute(new Float32Array(PEOPLE * 3), 3).setUsage(T.DynamicDrawUsage))
  const crowdLook = surface({roughness: .85}, {
    name: 'crowd', vertexHead: 'attribute float aPart;attribute vec3 iCoat,iStep;flat varying float vPart;flat varying vec3 vCoat;flat varying float vSeed;uniform float uTime;',
    // iStep: stride phase, walking amount, cheer. Limbs hinge at hip and shoulder.
    vertex: `vPart=aPart;vCoat=iCoat;vSeed=iStep.x-floor(iStep.x);float w=iStep.x*6.283;float sw=sin(w)*.55*iStep.y;
      if(aPart>.5&&aPart<2.5){float a=aPart<1.5?sw:-sw;vec3 q=transformed-vec3(0.,.86,0.);transformed=vec3(q.x,q.y*cos(a)-q.z*sin(a),q.y*sin(a)+q.z*cos(a))+vec3(0.,.86,0.);}
      if(aPart>4.5){float s=aPart<5.5?-1.:1.;float a=(aPart<5.5?-sw:sw)*.8;vec3 q=transformed-vec3(s*.21,1.38,0.);q=vec3(q.x,q.y*cos(a)-q.z*sin(a),q.y*sin(a)+q.z*cos(a));
        float r=s*iStep.z*(2.55+.3*sin(uTime*11.+iCoat.x*30.));q=vec3(q.x*cos(r)-q.y*sin(r),q.x*sin(r)+q.y*cos(r),q.z);transformed=q+vec3(s*.21,1.38,0.);}
      transformed.y+=abs(cos(w))*.035*iStep.y+iStep.z*max(0.,sin(uTime*9.+iCoat.y*20.))*.16;
      // Anyone the camera would walk through steps out of the picture.
      if(!isOrthographic)transformed*=smoothstep(1.7,2.3,distance(instanceMatrix[3].xyz+vec3(0.,1.1,0.),cameraPosition));`,
    head: 'flat varying float vPart;flat varying vec3 vCoat;flat varying float vSeed;',
    color: `vec3 skin=mix(vec3(.72,.46,.33),vec3(.22,.11,.07),fract(vCoat.x*37.));vec3 trousers=mix(vec3(.05,.06,.09),vec3(.24,.21,.17),fract(vCoat.y*53.));
      diffuseColor.rgb=vPart<.5||vPart>4.5?vCoat:vPart<2.5?trousers:vPart<3.5?skin:mix(vec3(.03,.02,.015),vec3(.35,.2,.08),fract(vCoat.z*29.));`
  })
  const crowd = new T.InstancedMesh(human, crowdLook, PEOPLE); crowd.castShadow = true; crowd.receiveShadow = true; crowd.frustumCulled = false; scene.add(crowd)
  const coats = [0xc8503c, 0xe6b84e, 0x2f6f73, 0xe4dccb, 0x39455a, 0x7f3e55, 0x6f8f6a, 0x90a9bd, 0x26282d], people = []
  for (let i = 0; i < PEOPLE; i++) { c.set(random.pick(coats)); human.attributes.iCoat.setXYZ(i, c.r, c.g, c.b); people.push({x: 0, z: 0, axis: 0, dir: 1, v: random.range(1.05, 1.7), phase: random(), off: random.range(1.7, 4.2), live: false, cheer: 0, idle: random() < .14, yaw: 0, still: 0}) }
  const walk = new T.Matrix4()
  function seed(h, focus, first) {
    // Pick a kerb line of some block between 20 and 95 metres away.
    for (let t = 0; t < 8; t++) {
      const a = Math.random() * TAU, r = (first ? 8 : 55) + Math.random() * (first ? 85 : 40), x = focus.x + Math.cos(a) * r, z = clamp(focus.z + Math.sin(a) * r, -515, 392)
      const s = x < 0 ? -1 : 1, col = Math.floor((Math.abs(x) - X0) / PITCH), row = Math.floor((z + 520) / PITCH)
      if (col < 0 || col >= COLS || row < 0 || row >= ROWS) continue
      const bx = s > 0 ? X0 + col * PITCH : -(X0 + col * PITCH + BLOCK), bz = -520 + row * PITCH
      h.axis = Math.random() < .5 ? 0 : 1; const far = Math.random() < .5, off = h.off * .55
      h.x0 = bx + off; h.x1 = bx + BLOCK - off; h.z0 = bz + off; h.z1 = bz + BLOCK - off
      if (h.axis) { h.x = far ? h.x1 : h.x0; h.z = clamp(z, h.z0, h.z1) } else { h.z = far ? h.z1 : h.z0; h.x = clamp(x, h.x0, h.x1) }
      h.dir = Math.random() < .5 ? -1 : 1; h.live = true; h.y = 0; return
    }
    h.live = false
  }
  let warm = false
  function stroll(dt, focus, speed, landed) {
    for (let i = 0; i < PEOPLE; i++) {
      const h = people[i], dx = focus.x - h.x, dz = focus.z - h.z, near = Math.hypot(dx, dz)
      if (!h.live || near > 108) { seed(h, focus, !warm); if (!h.live) { crowd.setMatrixAt(i, walk.makeScale(0, 0, 0)); continue } }
      // A low, fast pass gets a cheer.
      if (near < 17 && focus.y < 16 && (speed > 17 || landed)) h.still = 1.6 + Math.random()
      h.still = Math.max(0, h.still - dt); const looking = h.still > 0
      h.cheer = damp(h.cheer, looking ? 1 : 0, 9, dt)
      const go = looking || h.idle ? 0 : 1
      h.phase += dt * h.v * .72 * go
      if (go) { if (h.axis) { h.z += h.dir * h.v * dt; if (h.z > h.z1 || h.z < h.z0) { h.z = clamp(h.z, h.z0, h.z1); h.axis = 0; h.dir = h.x > (h.x0 + h.x1) / 2 ? -1 : 1 } } else { h.x += h.dir * h.v * dt; if (h.x > h.x1 || h.x < h.x0) { h.x = clamp(h.x, h.x0, h.x1); h.axis = 1; h.dir = h.z > (h.z0 + h.z1) / 2 ? -1 : 1 } } }
      const want = looking ? Math.atan2(-dx, -dz) : h.axis ? (h.dir > 0 ? Math.PI : 0) : h.dir > 0 ? -Math.PI / 2 : Math.PI / 2
      h.yaw += Math.atan2(Math.sin(want - h.yaw), Math.cos(want - h.yaw)) * (1 - Math.exp(-dt * 8))
      crowd.setMatrixAt(i, walk.makeRotationY(h.yaw).setPosition(h.x, 0, h.z)); human.attributes.iStep.setXYZ(i, h.phase, go, h.cheer)
    }
    warm = true; crowd.instanceMatrix.needsUpdate = true; human.attributes.iStep.needsUpdate = true
  }

  // ---------------------------------------------------------------- gulls
  const GULLS = 72
  const bird = new T.BufferGeometry(); {
    const pts = [], wing = [], tri = (a, b, c, w) => { pts.push(...a, ...b, ...c); wing.push(...w) }
    tri([0, .03, -.42], [-.09, 0, .1], [.09, 0, .1], [0, 0, 0]); tri([-.09, 0, .1], [0, .02, .48], [.09, 0, .1], [0, 0, 0])
    for (const s of [-1, 1]) { tri([s * .05, .02, -.16], [s * .06, .02, .14], [s * .52, .02, -.06], [0, 0, 1]); tri([s * .52, .02, -.2], [s * .05, .02, -.16], [s * .52, .02, -.06], [1, 0, 1]); tri([s * .52, .02, -.2], [s * .52, .02, -.02], [s * 1.08, .02, .1], [1, 1, 2]) }
    bird.setAttribute('position', new T.Float32BufferAttribute(pts, 3)); bird.setAttribute('aWing', new T.Float32BufferAttribute(wing, 1)); bird.computeVertexNormals()
    bird.setAttribute('iFlap', new T.InstancedBufferAttribute(new Float32Array(GULLS * 2), 2).setUsage(T.DynamicDrawUsage))
  }
  const gullMesh = new T.InstancedMesh(bird, surface({side: T.DoubleSide, roughness: .9}, {name: 'gull', vertexHead: 'attribute float aWing;attribute vec2 iFlap;varying float vWing;', vertex: 'vWing=aWing;float f=sin(iFlap.x)*iFlap.y;transformed.y+=aWing*(.05+f*.30)-step(1.5,aWing)*(.10+f*.14);',
    head: 'varying float vWing;', color: 'diffuseColor.rgb=mix(vec3(.93),mix(vec3(.55,.60,.66),vec3(.05),smoothstep(1.5,1.9,vWing)),smoothstep(.1,.5,vWing));', last: 'outgoingLight+=diffuseColor.rgb*uHaze*.18;'}), GULLS)
  gullMesh.castShadow = true; gullMesh.frustumCulled = false; scene.add(gullMesh)
  const flocks = Array.from({length: 6}, (_, i) => ({c: new V([-40, 260, -318, 120, -235, 330][i], [44, 62, 74, 128, 40, 44][i], [470, 430, 560, -90, 10, 200][i]), r: [46, 60, 24, 58, 44, 50][i], scare: 0}))
  const gulls = Array.from({length: GULLS}, (_, i) => ({f: flocks[i % 6], a: random() * TAU, r: random.range(.5, 1.2), h: random.range(-9, 9), v: random.range(.7, 1.2), p: new V(), last: new V(), flap: random() * 9, push: new V()}))
  function soar(dt, time, focus) {
    for (let i = 0; i < GULLS; i++) {
      const g = gulls[i], f = g.f
      g.a += dt * g.v * 9 / (f.r * g.r)
      p.set(f.c.x + Math.cos(g.a) * f.r * g.r, f.c.y + g.h + Math.sin(g.a * 2.3 + i) * 3, f.c.z + Math.sin(g.a) * f.r * g.r * .8)
      const away = p.clone().add(g.push).sub(focus), d = away.length()
      if (d < 11) g.push.addScaledVector(away.normalize(), (11 - d) * dt * 9)
      g.push.multiplyScalar(Math.exp(-dt * .6)); p.add(g.push)
      dir.subVectors(p, g.last); g.last.copy(p); const l = dir.length()
      const busy = Math.min(1, g.push.length() * .25 + (Math.sin(time * .5 + i * 1.7) > .2 ? .7 : 0))
      g.flap += dt * (5 + 9 * busy)
      if (l > 1e-4) { const yaw = Math.atan2(-dir.x, -dir.z); q.setFromAxisAngle(UP, yaw).multiply(roll.setFromAxisAngle(dir.set(0, 0, 1), .28)) }
      gullMesh.setMatrixAt(i, m.compose(p, q, one)); bird.attributes.iFlap.setXY(i, g.flap, .15 + .85 * busy)
    }
    gullMesh.instanceMatrix.needsUpdate = true; bird.attributes.iFlap.needsUpdate = true
  }

  let time = 0
  return {
    cars, cabins, ferry, people, gulls,
    // Fixed step: anything a body can touch.
    step(dt, focus) { time += dt; drive(dt, focus); ride(dt); sail(dt, time) },
    // Once per frame: anything only seen.
    draw(dt, focus, speed, landed, camera) {
      drawCars(); cabins.forEach((x, i) => cabinMesh.setMatrixAt(i, m.compose(x.mover.position, x.mover.quaternion, one))); cabinMesh.instanceMatrix.needsUpdate = true
      boats.forEach((b, i) => boatMesh.setMatrixAt(i, m.compose(b.mover.position, b.mover.quaternion, one))); boatMesh.instanceMatrix.needsUpdate = true
      if (dt > 0) { crowd.visible = focus.y < 90; if (crowd.visible) stroll(dt, focus, speed, landed); soar(dt, time, focus) }
    },
    // Something landed on this mover: springs dip, cabins sway.
    bump(mover, power) { if (mover?.car) mover.car.sinkRate += power * 2.2; const x = cabins.find(k => k.mover === mover); if (x) x.swingRate += (Math.random() - .5) * .8 },
    set density(v) { crowd.count = Math.round(PEOPLE * v); gullMesh.count = Math.round(GULLS * Math.max(.3, v)) }
  }
}
