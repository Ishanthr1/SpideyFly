import {Vector3, Quaternion, Euler, Matrix4} from 'three'
import {clamp, damp, dampAngle, ease, sat, smoothstep, bell, wrap, TAU} from './util.js'

// Poses are angles, not clips. Each frame the current state names the poses it
// wants, weights chase those names, and the weighted set is blended bone by
// bone. Hands that hold something are solved last, so they stay on it.
const V = Vector3, Q = Quaternion, D = Math.PI / 180, S = Math.SQRT1_2
const ORDER = ['hips', 'spine', 'chest', 'neck', 'head', 'armL', 'foreL', 'handL', 'fingL', 'legL', 'shinL', 'footL', 'armR', 'foreR', 'handR', 'fingR', 'legR', 'shinR', 'footR']
const AT = Object.fromEntries(ORDER.map((n, i) => [n, i])), N = ORDER.length
const X = new V(1, 0, 0), Y = new V(0, 1, 0), Z = new V(0, 0, 1)
const q = new Q(), q2 = new Q(), q3 = new Q(), e = new Euler(), m = new Matrix4(), m2 = new Matrix4()
const a = new V(), b = new V(), c = new V(), d = new V(), u = new V(), f = new V(), w = new V()

// Bind frames of the arms: down the bone, elbow hinge, and their product.
const BIND = [-1, 1].map(s => {
  const x = new V(s * S, -S, 0), h = new V().crossVectors(x, new V(0, 0, -1)).normalize()
  return {along: x, hinge: h, inverse: new Matrix4().makeBasis(x, h, new V().crossVectors(x, h)).invert()}
})
// Upper arm along u, forearm along f, both in chest space.
function aimArm(side, u, f, upper, fore) {
  const B = BIND[side], bend = Math.acos(clamp(u.dot(f), -1, 1))
  a.crossVectors(u, f)
  if (a.lengthSq() < 1e-5) { a.crossVectors(u, b.set(side ? -.25 : .25, .15, -1)) }
  a.normalize(); b.crossVectors(u, a)
  upper.setFromRotationMatrix(m.makeBasis(u, a, b).multiply(B.inverse))
  fore.setFromAxisAngle(B.hinge, bend)
}
const euler = (out, pitch, yaw = 0, roll = 0) => out.setFromEuler(e.set(-pitch * D, yaw * D, roll * D, 'YXZ'))
function aimLeg(side, [pitch = 0, out = 4, splay = 0, knee = 5, foot = 0], leg, shin, ankle) {
  const s = side ? 1 : -1
  leg.setFromAxisAngle(Y, -s * splay * D).multiply(q.setFromAxisAngle(Z, s * out * D)).multiply(q.setFromAxisAngle(X, pitch * D))
  shin.setFromAxisAngle(X, -knee * D); ankle.setFromAxisAngle(X, foot * D)
}

const cell = new Q(), cell2 = new Q(), cell3 = new Q()
// Arms are [outward, up, forward] directions, so one entry can serve both.
function write(out, p) {
  const put = (name, value) => { const i = AT[name] * 4; out[i] = value.x; out[i + 1] = value.y; out[i + 2] = value.z; out[i + 3] = value.w }
  for (const n of ['hips', 'spine', 'chest', 'neck', 'head']) put(n, euler(cell, ...(p[n] || [0])))
  for (const side of [0, 1]) {
    const k = side ? 'R' : 'L', s = side ? 1 : -1
    const [up, lo] = p['arm' + k] || p.arm || [[.25, -1, .03], [.12, -1, .22]]
    u.set(up[0] * s, up[1], -up[2]).normalize(); f.set(lo[0] * s, lo[1], -lo[2]).normalize()
    aimArm(side, u, f, cell, cell2); put('arm' + k, cell); put('fore' + k, cell2)
    const hand = p['hand' + k] || p.hand || [0, 0]
    put('hand' + k, cell.setFromAxisAngle(Z, -s * hand[0] * D).multiply(cell2.setFromAxisAngle(BIND[side].along, s * (hand[1] || 0) * D)))
    put('fing' + k, cell.setFromAxisAngle(Z, -s * (p['curl' + k] ?? p.curl ?? 28) * D))
    aimLeg(side, p['leg' + k] || p.leg || [0], cell, cell2, cell3)
    put('leg' + k, cell); put('shin' + k, cell2); put('foot' + k, cell3)
  }
  return out
}

const STILL = {
  idle: {hips: [0, 0, 0], spine: [2, 4], chest: [3, 4], neck: [2], head: [-3, -6], armR: [[.24, -1, .02], [.08, -1, .30]], armL: [[.52, -1, -.18], [-.62, -.55, .42]], curlL: 60, legR: [2, 5, 10, 3, 0], legL: [8, 9, 24, 16, 6]},
  load: {hips: [14], spine: [20], chest: [16], neck: [-10], head: [-22], arm: [[.42, -.7, -.75], [.18, -.55, -.95]], curl: 70, leg: [74, 11, 16, 104, 30]},
  rise: {hips: [-4], spine: [-6], chest: [-9], neck: [-4], head: [-12], armR: [[.62, .95, .25], [.25, 1, .22]], armL: [[1, .22, -.35], [.85, -.25, -.55]], curl: 34, legR: [66, 6, 4, 92, -34], legL: [-16, 5, 0, 26, -46]},
  float: {hips: [6], spine: [4], chest: [-4], neck: [-2], head: [-4], armR: [[1, .34, .28], [.8, .62, .5]], armL: [[1, .10, -.25], [.9, .45, -.2]], curl: 26, legR: [48, 13, 14, 74, -26], legL: [8, 11, 6, 46, -34]},
  fall: {hips: [10], spine: [-4], chest: [-12], neck: [-10], head: [-10], armR: [[1, .42, -.15], [.7, .85, .22]], armL: [[1, .50, -.05], [.62, .9, .3]], curl: 16, legR: [16, 17, 8, 58, -24], legL: [-8, 14, 4, 40, -36]},
  sky: {hips: [0], spine: [-10], chest: [-18], neck: [-20], head: [-22], arm: [[1, .10, .28], [.55, .55, .85]], curl: 12, leg: [-18, 22, 6, 44, -38]},
  dive: {hips: [0], spine: [0], chest: [-5], neck: [-14], head: [-20], arm: [[.40, -1, -.24], [.10, -1, -.16]], curl: 12, hand: [-10, 0], legR: [-6, 1.5, 0, 7, -58], legL: [2, 1.5, 0, 16, -58]},
  // Four ways to hang off a line, each with a back, a bottom and a front.
  hangBack: {hips: [-12, 10], spine: [-14, 8], chest: [-12, 8, 6], neck: [-6], head: [-10, -12], arm: [[1, .1, -.6], [.9, -.25, -.7]], curl: 40, legR: [-28, 6, 0, 54, -42], legL: [-8, 5, 0, 82, -36]},
  hangLow: {hips: [10, 4], spine: [8, 6], chest: [2, 8, 8], neck: [-6], head: [-8, -10], arm: [[1, -.25, -.45], [.72, -.72, .15]], curl: 40, legR: [44, 3, 0, 14, -44], legL: [58, 3, 0, 26, -40]},
  hangFront: {hips: [-6, 6], spine: [-8, 6], chest: [-12, 10, 8], neck: [-6], head: [-8, -14], arm: [[1, .35, -.45], [.92, .6, -.1]], curl: 30, legR: [84, 9, 8, 96, -30], legL: [4, 7, 2, 24, -48]},
  tuckBack: {hips: [-4], spine: [-6], chest: [-8], neck: [-8], head: [-10], arm: [[.3, 1, .1], [.1, 1, .1]], curl: 100, leg: [-14, 5, 0, 66, -40]},
  tuckLow: {hips: [18], spine: [16], chest: [8], neck: [-14], head: [-20], arm: [[.3, 1, .1], [.1, 1, .1]], curl: 100, leg: [98, 4, 4, 112, -24]},
  tuckFront: {hips: [-10], spine: [-10], chest: [-14], neck: [-8], head: [-8], arm: [[.3, 1, .1], [.1, 1, .1]], curl: 100, legR: [70, 8, 6, 26, -46], legL: [44, 6, 2, 20, -48]},
  starBack: {hips: [-6, 24], spine: [-8, 14], chest: [-6, 12, 14], neck: [-4], head: [-6, -26], arm: [[1, .55, -.3], [1, .7, -.1]], curl: 10, legR: [-22, 10, 0, 18, -50], legL: [-10, 22, 0, 40, -44]},
  starLow: {hips: [4, 20], spine: [2, 14], chest: [-4, 14, 14], neck: [-4], head: [-4, -26], arm: [[1, 0, -.35], [1, .25, -.15]], curl: 8, legR: [22, 14, 0, 6, -52], legL: [16, 26, 6, 50, -40]},
  starFront: {hips: [-12, 10], spine: [-12, 10], chest: [-14, 12, 14], neck: [-4], head: [2, -22], arm: [[1, .5, -.2], [.9, .8, .1]], curl: 8, legR: [40, 30, 10, 8, -52], legL: [18, 26, 6, 14, -52]},
  sideBack: {hips: [0, -22], spine: [-4, -14], chest: [-2, -10, 4], neck: [-2], head: [-4, 30], arm: [[.75, -.7, .35], [-.35, -.35, .9]], curl: 60, legR: [12, 6, 0, 88, -30], legL: [-10, 4, 0, 96, -30]},
  sideLow: {hips: [8, -26], spine: [6, -14], chest: [2, -10, 4], neck: [-4], head: [-8, 34], arm: [[.75, -.7, .35], [-.35, -.35, .9]], curl: 60, legR: [62, 6, 0, 94, -26], legL: [36, 4, 0, 104, -30]},
  sideFront: {hips: [-4, -14], spine: [-6, -10], chest: [-8, -8, 6], neck: [-4], head: [-4, 22], arm: [[.9, .2, .1], [.7, .7, .5]], curl: 24, legR: [92, 7, 4, 70, -34], legL: [20, 5, 0, 62, -40]},
  reach: {hips: [0], spine: [-4], chest: [-6], neck: [-10], head: [-14], armR: [[.12, 1, .2], [.03, 1, .16]], armL: [[.12, 1, .2], [.03, 1, .16]], curl: 100, legR: [-10, 3, 0, 14, -54], legL: [22, 3, 0, 60, -40]},
  perch: {hips: [22, 6], spine: [22, 4], chest: [14, 4], neck: [-14], head: [-26, -8], armR: [[.34, -.86, .52], [.02, -.94, .34]], armL: [[.5, -.62, .72], [-.62, -.30, .72]], curlR: 20, curlL: 46, legR: [70, 12, 26, 130, 14], legL: [106, 13, 24, 122, 24]},
  perchTall: {hips: [4, -8], spine: [6, -4], chest: [2, -4], neck: [-2], head: [-4, 10], armR: [[.5, -.95, .1], [-.5, -.45, .74]], armL: [[.3, -1, -.05], [.12, -1, .2]], curl: 44, legR: [38, 9, 20, 62, 24], legL: [2, 7, 14, 6, 4]},
  land: {hips: [26], spine: [22], chest: [14], neck: [-14], head: [-26], armR: [[.55, -.72, .42], [.25, -.9, .42]], armL: [[1, .1, -.5], [.9, .35, -.5]], curl: 24, legR: [92, 10, 18, 118, 26], legL: [42, 14, 26, 112, 40]},
  tuck: {hips: [10], spine: [34], chest: [28], neck: [22], head: [22], arm: [[.45, -.72, .75], [-.5, -.62, .62]], curl: 80, leg: [118, 5, 8, 134, -20]},
  cling: {hips: [-8], spine: [2], chest: [4], neck: [-10], head: [-20], armR: [[.7, .75, .55], [.05, .8, .85]], armL: [[.85, .1, .6], [.05, .45, .95]], curl: 20, hand: [-28, 0], legR: [78, 24, 26, 98, 28], legL: [42, 20, 24, 84, 26]},
  slide: {hips: [-6], spine: [-6], chest: [-6], neck: [-4], head: [6, 18], armR: [[.6, .95, .35], [.0, .9, .6]], armL: [[1, .0, -.3], [.8, .4, -.2]], curl: 24, hand: [-24, 0], legR: [58, 12, 10, 72, 18], legL: [22, 14, 14, 52, 24]},
  kick: {hips: [-18, 10], spine: [-10, 6], chest: [2, 6], neck: [8], head: [18, -8], armR: [[1, .2, -.4], [.8, .6, -.2]], armL: [[.8, -.2, .5], [.1, .3, 1]], curl: 90, legR: [86, 2, 0, 6, -12], legL: [58, 8, 10, 112, -10]},
  layout: {hips: [-8], spine: [-14], chest: [-14], neck: [-10], head: [-14], arm: [[1, .35, -.2], [1, .5, -.1]], curl: 8, leg: [-14, 2, 0, 10, -56]},
  pike: {hips: [30], spine: [26], chest: [18], neck: [6], head: [4], arm: [[.24, -.3, 1], [.05, -.45, 1]], curl: 12, leg: [118, 2, 0, 4, -50]},
  spin: {hips: [0], spine: [-2], chest: [-2], neck: [-4], head: [-4, 20], armR: [[.35, -.35, .8], [-.9, .1, .4]], armL: [[.35, -.45, .7], [-.9, .3, .35]], curl: 60, legR: [6, 1, 0, 10, -52], legL: [16, 1, 0, 44, -44]},
  salute: {hips: [-4, 14], spine: [-8, 8], chest: [-10, 8, -8], neck: [0], head: [-4, 10], armR: [[.95, .1, .3], [-.72, .66, .3]], armL: [[1, .1, -.5], [.9, -.3, -.6]], curl: 10, legR: [58, 10, 14, 96, -26], legL: [-10, 5, 0, 18, -50]},
  recline: {hips: [-34], spine: [6], chest: [8], neck: [14], head: [10], arm: [[.85, .42, -.12], [-.72, .62, -.18]], curl: 70, legR: [46, 3, 0, 66, -30], legL: [34, 3, 0, 12, -46]}
}
const HANG = [['hangBack', 'hangLow', 'hangFront'], ['tuckBack', 'tuckLow', 'tuckFront'], ['starBack', 'starLow', 'starFront'], ['sideBack', 'sideLow', 'sideFront']]
const baked = Object.fromEntries(Object.entries(STILL).map(([k, p]) => [k, write(new Float32Array(N * 4), p)]))

// Directions are read as you see Tern from behind.
export const TRICKS = [
  {id: 'gybe', name: 'Gybe', axis: [0, 0, 1], turns: 1, time: .62, pose: 'layout', points: 120, key: 'left'},
  {id: 'corkscrew', name: 'Corkscrew', axis: [0, 0, -1], turns: 2, time: .86, pose: 'spin', points: 170, key: 'right'},
  {id: 'capsize', name: 'Capsize', axis: [1, 0, 0], turns: 1, time: .74, pose: 'layout', points: 150, key: 'back'},
  {id: 'bowsprit', name: 'Bowsprit', axis: [-1, 0, 0], turns: 1, time: .70, pose: 'pike', points: 140, key: 'front'},
  {id: 'whirligig', name: 'Whirligig', axis: [0, 1, 0], turns: 2, time: .84, pose: 'spin', points: 160, key: 'none'},
  {id: 'hammock', name: 'Hammock', axis: [1, 0, 0], turns: 0, time: .95, pose: 'recline', points: 130, key: 'high'},
  {id: 'salute', name: 'Captain’s salute', axis: [0, 1, 0], turns: 0, time: .85, pose: 'salute', points: 110, key: 'dive'}
]

// Cycles are written each frame. phase runs 0..1 over two steps.
function stride(phase, pace) {
  const t = phase * TAU, sprint = smoothstep(pace, 6, 13), amp = 1.0 * smoothstep(pace, .2, 5)
  const legs = [0, 1].map(k => {
    const p = t + (k ? 0 : Math.PI), swing = Math.sin(p), lift = Math.cos(p)
    // Forward swing folds the knee; the back half of the stride straightens it.
    const pitch = (5 + 15 * sprint) * amp + swing * (28 + 26 * sprint) * amp
    const knee = 8 + amp * ((40 + 58 * sprint) * smoothstep(lift, -.35, .9) + 10 * smoothstep(-swing, .3, 1))
    return [pitch, 2.5, 3, knee, amp * (-26 * smoothstep(-swing, .2, 1) + 14 * smoothstep(swing, .3, 1))]
  })
  const s = Math.sin(t), k = amp * (.55 + .45 * sprint)
  const arm = v => [[.34, -1, v * 1.15 * k], [-.05 - .1 * k, -.7 + .95 * k * (.35 + .65 * sat(v + .4)), .55 + .55 * k + v * .75 * k]]
  return {
    hips: [4 + 9 * sprint, s * 9 * k, Math.cos(t) * 2.4 * k], spine: [4 + 6 * sprint, -s * 7 * k], chest: [3 + 4 * sprint, -s * 10 * k], neck: [-3 - 5 * sprint, s * 4 * k], head: [-3 - 9 * sprint, s * 6 * k],
    armR: arm(-s), armL: arm(s), curl: 64, legR: legs[1], legL: legs[0], bob: Math.abs(Math.cos(t)) * amp * (.03 + .045 * sprint)
  }
}

export function makeMotion(hero, body) {
  const {bones, list, rest, root} = hero
  const weights = {}, pose = new Float32Array(N * 4), cycle = new Float32Array(N * 4)
  const frame = new Q(), want = new Q(), spinQ = new Q(), centre = new V(), offset = new V(), lastVel = new V(), pull = new V(), sway = new V(), swayRate = new V()
  const hand = [0, 1].map(() => ({weight: 0, goal: new V(), want: 0}))
  let phase = 0, squash = 0, squashRate = 0, trick = null, trickAge = 0, throwAge = 9, throwHand = 1, hang = HANG[0], hangIndex = 0, pitch = 0, bank = 0, lift = 0, plant = 0, clock = 0, rollAge = 9, fresh = true, longFall = 0, bob = 0, heldLine = new V(), lookYaw = 0, lookPitch = 0, startleAge = 9
  const target = {}

  function startTrick(t) { trick = t; trickAge = 0 }
  function event(ev) {
    if (ev.type === 'throw') { throwAge = 0; throwHand = ev.hand; hangIndex = (hangIndex + 1 + (Math.random() * 2 | 0)) % HANG.length; hang = HANG[hangIndex] }
    else if (ev.type === 'land') { squashRate += Math.min(9, 2 + ev.fall * .22); rollAge = ev.roll ? 0 : 9; trick = null }
    else if (ev.type === 'perch') squashRate += 5
    else if (ev.type === 'taut') pull.y -= ev.force * 3
    else if (ev.type === 'pull' || ev.type === 'zip') throwAge = 0
    else if (ev.type === 'tangle') { trick = null; startleAge = 0 }
    else if (ev.type === 'jump' || ev.type === 'launch') squashRate -= 3
  }

  // Which poses, how strongly, and which way the whole body faces.
  function choose(dt, look) {
    for (const k in target) target[k] = 0
    const v = body.vel, flat = Math.hypot(v.x, v.z), speed = v.length()
    const say = (k, x = 1) => { target[k] = Math.max(target[k] || 0, x) }
    const yaw = body.facing
    offset.set(0, 0, 0)
    let turnRate = 12, blend = 11, planted = 0, wantPitch = 0, wantBank = 0
    const heading = q => q.setFromAxisAngle(Y, yaw)
    const lean = () => want.multiply(q.setFromAxisAngle(X, -pitch)).multiply(q.setFromAxisAngle(Z, bank))
    const state = body.state
    if (state === 'ground') {
      heading(want); planted = 1; blend = 13
      phase = (phase + dt * (flat < .3 ? 0 : flat / (2.1 + 1.55 * smoothstep(flat, 4, 13)))) % 1
      const moving = smoothstep(flat, .25, 1.6)
      if (body.charge > 0) { say('load', .35 + .65 * body.charge); say('stride', moving * .5) } else { say('stride', moving); say('idle', 1 - moving) }
      if (rollAge < .5) { say('tuck', 1); target.stride = .1; planted = .3; blend = 26 }
      wantBank = clamp(wrap(yaw - lookYaw) * 0, -.3, .3)
      turnRate = 18
    } else if (state === 'perch') {
      heading(want); planted = 1; blend = 15
      const tall = smoothstep(body.age, 3.2, 4.6)
      if (body.charge > 0) say('load'); else { say('perch', 1 - tall); say('perchTall', tall) }
    } else if (state === 'air') {
      longFall = v.y < -26 && !body.diving ? longFall + dt : 0
      if (body.diving) {
        say('dive'); wantPitch = clamp(Math.atan2(flat, v.y), .4, 2.85); turnRate = 9
      } else if (longFall > .5) { say('sky'); wantPitch = 1.25; turnRate = 6 } else {
        const up = smoothstep(v.y, 1, 9), down = smoothstep(-v.y, 3, 14)
        say('rise', up); say('fall', down); say('float', 1 - Math.max(up, down))
        wantPitch = clamp(speed * .006, 0, .4) + down * .22 - up * .06
      }
      heading(want); lean()
      wantBank = clamp(wrap(Math.atan2(-v.x, -v.z) - yaw) * -.5, -.6, .6) * (flat > 5 ? 1 : 0)
    } else if (state === 'swing') {
      const line = body.line
      heldLine.subVectors(line.anchor, body.chestAt(centre)); heldLine.normalize()
      a.subVectors(line.pivot, centre).normalize()
      // Hang along the line, keep some uprightness, lead with the hips on the way up.
      const along = -(a.x * line.course.x + a.z * line.course.z), s = clamp(along / .75, -1, 1)
      u.copy(a).multiplyScalar(.86).addScaledVector(Y, .22).addScaledVector(line.course, s > 0 ? -.10 * s : -.16 * s).normalize()
      f.set(-Math.sin(yaw), 0, -Math.cos(yaw)); basis(want, u, f)
      const back = smoothstep(-s, .05, .8), front = smoothstep(s, .05, .75)
      say(hang[0], back); say(hang[2], front); say(hang[1], 1 - Math.max(back, front))
      turnRate = 9; blend = 9
    } else if (state === 'wall') {
      const n = body.wall.normal, climb = v.y, side = Math.hypot(v.x, v.z)
      if (body.wall.slide) {
        u.copy(Y).addScaledVector(n, .12).normalize(); f.copy(n).negate(); basis(want, u, f)
        say(climb < -9 ? 'slide' : 'cling'); offset.copy(n).multiplyScalar(.16)
      } else {
        u.copy(n).multiplyScalar(.80).addScaledVector(Y, .62 - .2 * smoothstep(climb, 6, 14)).normalize(); f.copy(v).normalize(); basis(want, u, f)
        offset.copy(n).multiplyScalar(1.08 * u.dot(n) - .40)
        phase = (phase + dt * speed / 3.3) % 1; say('stride')
      }
      turnRate = 15; blend = 16
    } else if (state === 'zip') {
      heldLine.subVectors(body.zip.target, body.chestAt(centre)).normalize()
      const far = body.zip.target.distanceTo(body.pos)
      if (far < 9) { heading(want); say('perch', .4); say('float', .6) } else {
        say('reach'); u.copy(heldLine).multiplyScalar(.9).addScaledVector(Y, .38).normalize()
        f.set(-Math.sin(yaw), -.6, -Math.cos(yaw)); basis(want, u, f)
      }
      turnRate = 14; blend = 16
    } else if (state === 'strike') {
      say(body.age < .1 ? 'reach' : 'kick'); heading(want)
      want.multiply(q.setFromAxisAngle(X, .55)); turnRate = 16; blend = 20
    }
    if (trick && (state === 'air' || state === 'swing')) {
      for (const k in target) target[k] *= .06
      say(trick.pose); blend = 18
    }
    pitch = damp(pitch, wantPitch, body.diving ? 6 : 4.5, dt); bank = damp(bank, wantBank, 5, dt)
    if (fresh) frame.copy(want); else frame.slerp(want, 1 - Math.exp(-dt * turnRate))
    frame.normalize()
    plant = fresh ? planted : damp(plant, planted, 16, dt)
    return blend
  }
  function basis(out, up, toward) {
    b.copy(toward).addScaledVector(up, -toward.dot(up))
    if (b.lengthSq() < 1e-4) b.set(0, 0, -1).addScaledVector(up, up.z)
    b.normalize().negate(); c.crossVectors(up, b).normalize()
    return out.setFromRotationMatrix(m.makeBasis(c, up, b))
  }

  const chestQ = new Q(), armQ = new Q(), sh = new V(), goal = new V()
  const UPPER = .285, FORE = .262
  // Two-bone reach in chest space. The elbow falls outward and down.
  function reach(side, k) {
    const s = side ? 1 : -1, arm = side ? 'armR' : 'armL', fore = side ? 'foreR' : 'foreL'
    bones.chest.getWorldQuaternion(chestQ).invert(); sh.setFromMatrixPosition(bones[arm].matrixWorld)
    goal.subVectors(hand[side].goal, sh).applyQuaternion(chestQ)
    const len = goal.length(), l = clamp(len, .12, (UPPER + FORE) * .992)
    goal.multiplyScalar(1 / Math.max(len, 1e-4))
    const x = (UPPER * UPPER - FORE * FORE + l * l) / (2 * l), h = Math.sqrt(Math.max(0, UPPER * UPPER - x * x))
    w.set(s * .8, -.7, .35); w.addScaledVector(goal, -w.dot(goal)).normalize()
    u.copy(goal).multiplyScalar(x).addScaledVector(w, h).normalize()
    f.copy(goal).multiplyScalar(l).addScaledVector(u, -UPPER).normalize()
    aimArm(side, u, f, q2, q3)
    bones[arm].quaternion.slerp(q2, k); bones[fore].quaternion.slerp(q3, k)
    bones[arm].updateMatrixWorld(true)
  }

  function update(dt, time, look) {
    clock += dt; throwAge += dt; rollAge += dt; startleAge += dt
    lookYaw = look.yaw; lookPitch = look.pitch
    const blend = choose(dt, look), v = body.vel
    // ---- blend
    let sum = 0
    for (const k in target) {
      weights[k] = fresh ? target[k] : damp(weights[k] || 0, target[k], blend, dt)
      if (weights[k] < .003) weights[k] = 0
      sum += weights[k]
    }
    pose.fill(0)
    bob = 0
    for (const k in weights) {
      const k1 = weights[k] / (sum || 1); if (!k1) continue
      let src = baked[k]
      if (k === 'stride') { const st = stride(phase, Math.max(1, Math.hypot(v.x, v.z, body.state === 'wall' ? v.y : 0))); src = write(cycle, st); bob = st.bob * k1 }
      for (let i = 0; i < N * 4; i += 4) {
        const s = pose[i] * src[i] + pose[i + 1] * src[i + 1] + pose[i + 2] * src[i + 2] + pose[i + 3] * src[i + 3] < 0 ? -k1 : k1
        pose[i] += src[i] * s; pose[i + 1] += src[i + 1] * s; pose[i + 2] += src[i + 2] * s; pose[i + 3] += src[i + 3] * s
      }
    }
    for (let i = 0; i < N; i++) list[i].quaternion.set(pose[i * 4], pose[i * 4 + 1], pose[i * 4 + 2], pose[i * 4 + 3]).normalize()

    // ---- secondary motion: limbs lag behind what the body does
    if (dt > 0) {
      a.subVectors(v, lastVel).multiplyScalar(1 / Math.max(dt, .004)); lastVel.copy(v)
      if (a.length() > 160) a.setLength(160)
      a.add(pull.multiplyScalar(30)); pull.set(0, 0, 0)
      a.applyQuaternion(q.copy(frame).invert())
      const h = Math.min(dt, .033)
      swayRate.addScaledVector(sway, -150 * h).multiplyScalar(Math.exp(-h * 13)).addScaledVector(a, h * .62)
      sway.addScaledVector(swayRate, h); if (sway.length() > .5) sway.setLength(.5)
      squashRate += -squash * 190 * h; squashRate *= Math.exp(-h * 15); squash = clamp(squash + squashRate * h, -.2, 1)
    }
    const loose = body.grounded ? .25 : 1
    bones.spine.quaternion.multiply(q.setFromAxisAngle(X, sway.z * .35 * loose)).multiply(q.setFromAxisAngle(Z, -sway.x * .35 * loose))
    for (const s of ['L', 'R']) {
      bones['leg' + s].quaternion.premultiply(q.setFromAxisAngle(X, -sway.z * .8 * loose)).premultiply(q.setFromAxisAngle(Z, sway.x * .7 * loose))
      bones['shin' + s].quaternion.multiply(q.setFromAxisAngle(X, -Math.max(0, sway.z + sway.y * .3) * .7 * loose))
      bones['arm' + s].quaternion.premultiply(q.setFromAxisAngle(X, -sway.z * .5 * loose))
    }
    // breathing, and a small flutter at speed
    const still = body.state === 'ground' || body.state === 'perch' ? 1 : 0
    bones.chest.quaternion.multiply(q.setFromAxisAngle(X, Math.sin(time * 1.9) * .018 * still))
    const buzz = smoothstep(v.length(), 28, 60) * .02
    if (buzz) for (const n of ['armL', 'armR', 'legL', 'legR']) bones[n].quaternion.multiply(q.setFromAxisAngle(X, Math.sin(time * 41 + n.length + n.charCodeAt(3)) * buzz))
    if (startleAge < .7) for (const n of ['armL', 'armR']) bones[n].quaternion.multiply(q.setFromAxisAngle(Z, Math.sin(startleAge * 34) * .5 * (1 - startleAge / .7)))

    // ---- eyes on where you are looking
    if (!trick && body.state !== 'strike') {
      f.set(-Math.sin(look.yaw) * Math.cos(look.pitch), Math.sin(look.pitch), -Math.cos(look.yaw) * Math.cos(look.pitch)).applyQuaternion(q.copy(frame).invert())
      const turn = clamp(Math.atan2(-f.x, -f.z), -1.1, 1.1), nod = clamp(Math.asin(clamp(f.y, -1, 1)), -.6, .6), k = f.z > .55 ? 0 : body.diving ? .25 : .5
      bones.neck.quaternion.premultiply(q.setFromEuler(e.set(nod * .3 * k, turn * .4 * k, 0))); bones.head.quaternion.premultiply(q.setFromEuler(e.set(nod * .6 * k, turn * .8 * k, 0)))
    }

    // ---- whole-body spin for tricks and rolls
    spinQ.identity()
    if (trick) {
      trickAge += dt
      const t = Math.min(1, trickAge / trick.time)
      if (trick.turns) spinQ.setFromAxisAngle(a.set(...trick.axis), trick.turns * TAU * (t < .5 ? .5 * Math.pow(2 * t, 1.5) : 1 - .5 * Math.pow(2 - 2 * t, 1.5)))
      if (t >= 1) trick = null
    }
    if (rollAge < .5) spinQ.setFromAxisAngle(X, -TAU * ease(rollAge / .5))
    // ---- place
    const low = rollAge < .5 ? bell(rollAge, 0, .12, .34, .5) : 0
    root.quaternion.copy(frame).multiply(spinQ)
    centre.copy(body.pos).addScaledVector(Y, 1.08 - low * .52).add(offset)
    lift = offset.lengthSq()
    root.position.set(0, -1.08, 0).applyQuaternion(root.quaternion).add(centre)
    bones.hips.position.copy(rest[0]); bones.hips.position.y -= Math.max(0, squash) * .34 * plant
    if (squash > 0 && plant > .01) for (const s of ['L', 'R']) {
      bones['leg' + s].quaternion.multiply(q.setFromAxisAngle(X, squash * 1.1 * plant)); bones['shin' + s].quaternion.multiply(q.setFromAxisAngle(X, -squash * 2.1 * plant)); bones['foot' + s].quaternion.multiply(q.setFromAxisAngle(X, squash * plant))
    }
    root.updateMatrixWorld(true)
    if (plant > .01) {
      // Set the hips so the lower foot meets the ground, whatever the pose.
      const floor = body.pos.y - .012
      let lowest = 9
      for (const s of ['L', 'R']) for (const [y, z] of [[-.088, -.15], [-.088, .06]]) lowest = Math.min(lowest, a.set(0, y, z).applyMatrix4(bones['foot' + s].matrixWorld).y - floor)
      if (rollAge > .5) { bones.hips.position.y += (-lowest + bob) * plant; root.updateMatrixWorld(true) }
    }

    // ---- hands on the line
    for (const h of hand) h.want = 0
    const state = body.state
    const held = state === 'swing' ? body.line.hand : throwHand
    if (state === 'swing') {
      const main = hand[held], other = hand[1 - held]
      sh.setFromMatrixPosition(bones[held ? 'armR' : 'armL'].matrixWorld)
      main.want = 1; main.goal.copy(sh).addScaledVector(heldLine, .535)
      if (hang === HANG[1]) { other.want = 1; other.goal.copy(sh).addScaledVector(heldLine, .30) }
    } else if (state === 'zip' || (state === 'strike' && body.age < .16)) {
      if (state === 'strike') heldLine.copy(v).normalize()
      for (const s of [0, 1]) { sh.setFromMatrixPosition(bones[s ? 'armR' : 'armL'].matrixWorld); hand[s].want = body.zip && body.zip.target.distanceTo(body.pos) < 9 ? 0 : 1; hand[s].goal.copy(sh).addScaledVector(heldLine, .52) }
    } else if (state === 'air' && look.pullAge < .24) {
      for (const s of [0, 1]) if (look.pullEnds[s]) { sh.setFromMatrixPosition(bones[s ? 'armR' : 'armL'].matrixWorld); hand[s].want = 1 - smoothstep(look.pullAge, .1, .24); hand[s].goal.copy(look.pullEnds[s]).sub(sh).normalize().multiplyScalar(.52).add(sh) }
    }
    for (const s of [0, 1]) {
      const h = hand[s]
      h.weight = fresh ? h.want : damp(h.weight, h.want, h.want > h.weight ? 24 : 9, dt)
      if (h.weight > .01 && !(trick && trick.turns)) reach(s, h.weight * (h.want ? 1 : ease(h.weight)))
      if (h.want) bones[s ? 'fingR' : 'fingL'].quaternion.slerp(q.setFromAxisAngle(Z, (s ? -1 : 1) * 1.6), h.weight)
      bones[s ? 'fingR' : 'fingL'].scale.setScalar(1 - .3 * h.weight)
    }
    root.updateMatrixWorld(true)
    fresh = false
  }

  return {update, event, startTrick, snap() { fresh = true; trick = null; rollAge = 9; squash = squashRate = 0; hero.settle() }, frame,
    get trick() { return trick }, get trickAge() { return trickAge }, get phase() { return phase }, get pitch() { return pitch }, set hang(i) { hangIndex = i; hang = HANG[i] }}
}
