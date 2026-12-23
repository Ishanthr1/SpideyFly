// Bakes Tern, the line-courier, from signed distance shapes to a skinned mesh.
//   node models/tern.mjs   writes src/tern.bin
// Everything about the character is defined here: edit a radius and re-run.
// Metres, Y up, facing -Z, +X is Tern's right hand. Bind pose has the arms 45
// degrees down because the line pulls them overhead more often than not.
import {writeFileSync} from 'node:fs'
import {deflateSync} from 'node:zlib'

const {hypot, abs, max, min, sqrt, exp, sin, cos, PI, atan2} = Math
const clamp = (x, a, b) => max(a, min(b, x))
const smin = (a, b, k) => { const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k * .25 }
const smax = (a, b, k) => -smin(-a, -b, k)

// ------------------------------------------------------------------ shapes
const ball = (c, r) => p => hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) - r
const egg = (c, r) => p => {
  const x = (p[0] - c[0]) / r[0], y = (p[1] - c[1]) / r[1], z = (p[2] - c[2]) / r[2]
  const k = hypot(x, y, z), g = hypot(x / r[0], y / r[1], z / r[2])
  return k < 1e-6 ? -min(...r) : k * (k - 1) / g
}
const cone = (a, b, ra, rb) => {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = d[0] ** 2 + d[1] ** 2 + d[2] ** 2
  return p => {
    const q = [p[0] - a[0], p[1] - a[1], p[2] - a[2]], t = clamp((q[0] * d[0] + q[1] * d[1] + q[2] * d[2]) / l, 0, 1)
    return hypot(q[0] - d[0] * t, q[1] - d[1] * t, q[2] - d[2] * t) - ra - (rb - ra) * t
  }
}
const frame = (o, x, y, z) => p => {
  const q = [p[0] - o[0], p[1] - o[1], p[2] - o[2]]
  return [q[0] * x[0] + q[1] * x[1] + q[2] * x[2], q[0] * y[0] + q[1] * y[1] + q[2] * y[2], q[0] * z[0] + q[1] * z[1] + q[2] * z[2]]
}
const brick = (h, r) => q => {
  const x = abs(q[0]) - h[0] + r, y = abs(q[1]) - h[1] + r, z = abs(q[2]) - h[2] + r
  return hypot(max(x, 0), max(y, 0), max(z, 0)) + min(max(x, y, z), 0) - r
}
const disc = (r, h, e) => q => { // axis along local x
  const a = hypot(q[1], q[2]) - r + e, b = abs(q[0]) - h + e
  return min(max(a, b), 0) + hypot(max(a, 0), max(b, 0)) - e
}
const blend = (k, ...f) => p => { let d = f[0](p); for (let i = 1; i < f.length; i++) d = smin(d, f[i](p), k); return d }
const both = f => { const l = f(-1), r = f(1); return p => p[0] < 0 ? l(p) : r(p) }

// ---------------------------------------------------------------- skeleton
const S = .7071
const J = {hips: [0, .97, .005], spine: [0, 1.09, .008], chest: [0, 1.25, .004], neck: [0, 1.475, .012], head: [0, 1.57, .0]}
for (const [n, s] of [['L', -1], ['R', 1]]) {
  const sh = [s * .172, 1.425, .01], el = [sh[0] + s * .285 * S, sh[1] - .285 * S, .014], wr = [el[0] + s * .262 * S, el[1] - .262 * S, .004]
  Object.assign(J, {['arm' + n]: sh, ['fore' + n]: el, ['hand' + n]: wr, ['fing' + n]: [wr[0] + s * .092 * S, wr[1] - .092 * S, .002],
    ['leg' + n]: [s * .092, .935, .002], ['shin' + n]: [s * .106, .51, -.012], ['foot' + n]: [s * .114, .10, .022]})
}
const PARENT = {hips: null, spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck'}
for (const n of 'LR') Object.assign(PARENT, {['arm' + n]: 'chest', ['fore' + n]: 'arm' + n, ['hand' + n]: 'fore' + n, ['fing' + n]: 'hand' + n, ['leg' + n]: 'hips', ['shin' + n]: 'leg' + n, ['foot' + n]: 'shin' + n})
const BONES = Object.keys(PARENT)
const far = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]
const REACH = { // segment and girth used for skin weights
  hips: [[0, .90, .0], [0, 1.03, .0], .125], spine: [[0, 1.05, 0], [0, 1.17, 0], .115], chest: [[0, 1.22, 0], [0, 1.41, 0], .125],
  neck: [J.neck, [0, 1.55, .004], .05], head: [[0, 1.60, 0], [0, 1.74, 0], .09]
}
for (const n of 'LR') {
  const s = n === 'L' ? -1 : 1
  REACH['arm' + n] = [far(J['arm' + n], J['fore' + n], .08), J['fore' + n], .048]; REACH['fore' + n] = [J['fore' + n], J['hand' + n], .042]
  REACH['hand' + n] = [J['hand' + n], J['fing' + n], .026]; REACH['fing' + n] = [J['fing' + n], [J['fing' + n][0] + s * .06, J['fing' + n][1] - .06, 0], .018]
  REACH['leg' + n] = [far(J['leg' + n], J['shin' + n], .1), J['shin' + n], .07]; REACH['shin' + n] = [J['shin' + n], J['foot' + n], .052]
  REACH['foot' + n] = [[s * .118, .06, .04], [s * .128, .05, -.12], .045]
}

// ---------------------------------------------------------------- garments
const at = (s, k) => far(J[s < 0 ? 'armL' : 'armR'], J[s < 0 ? 'foreL' : 'foreR'], k)
const on = (s, k) => far(J[s < 0 ? 'foreL' : 'foreR'], J[s < 0 ? 'handL' : 'handR'], k)

const legs = blend(.05, egg([0, .985, .006], [.150, .115, .112]), both(s => blend(.045,
  cone([s * .088, .925, .004], [s * .106, .52, -.010], .089, .060), cone([s * .106, .52, -.010], [s * .113, .33, .012], .060, .066),
  cone([s * .113, .33, .012], [s * .115, .22, .018], .066, .048), ball([s * .062, .93, .058], .078))))
const trousers = p => {
  // Cloth bunches behind the knee and above the boot.
  const knee = exp(-(((p[1] - .5) / .075) ** 2)), hem = exp(-(((p[1] - .33) / .05) ** 2))
  return legs(p) + .0036 * knee * sin(p[1] * 150 + p[0] * 40) + .0042 * hem * sin(p[1] * 175 - p[2] * 60)
}
const torso = blend(.075, egg([0, 1.315, .004], [.170, .165, .115]), egg([0, 1.12, .006], [.137, .125, .100]),
  both(s => cone([s * .035, 1.475, .016], [s * .165, 1.425, .012], .055, .062)), both(s => egg([s * .075, 1.345, -.062], [.082, .072, .055])))
const sleeves = both(s => blend(.04, cone(at(s, 0), at(s, 1), .069, .051), cone(at(s, 1), on(s, .46), .053, .047)))
const hem = p => { const r = hypot(p[0] / 1.33, p[2] - .006); return hypot(max(abs(r - .1) - .008, 0), max(abs(p[1] - 1.035) - .022, 0)) - .010 }
const cuffs = both(s => { const c = on(s, .44), d = [s * S, -S, 0]; return p => { const q = [p[0] - c[0], p[1] - c[1], p[2] - c[2]], t = q[0] * d[0] + q[1] * d[1]; const r = sqrt(max(0, q[0] ** 2 + q[1] ** 2 + q[2] ** 2 - t * t)); return hypot(max(r - .044, 0), max(abs(t) - .014, 0)) - .008 } })
const collar = p => {
  const tilt = 1.498 - p[2] * .24, r = hypot(p[0] / 1.05, p[2] - .012)
  const wall = abs(r - (.080 + (p[1] - 1.48) * .22)) - .0105, tall = abs(p[1] - tilt) - .046
  const gap = .034 - (abs(p[0]) + max(0, p[2] + .02) * 9)          // open at the throat
  return smax(smax(wall, tall, .018), gap, .018)
}
const jacketBody = blend(.05, torso, sleeves)
const jacket = p => {
  const elbow = min(...['foreL', 'foreR'].map(n => hypot(p[0] - J[n][0], p[1] - J[n][1], p[2] - J[n][2])))
  const crease = exp(-((elbow / .06) ** 2)) * .0034 * sin((p[1] - p[2]) * 160)
  let d = jacketBody(p) + crease + .0016 * sin(p[1] * 60 + abs(p[0]) * 45) * exp(-(((p[1] - 1.12) / .07) ** 2))
  d = smin(d, hem(p), .018); d = smin(d, cuffs(p), .012); 
  return smax(d, .995 - p[1] + .0, .01)
}
const boots = both(s => {
  const shape = blend(.045, cone([s * .114, .30, .014], [s * .116, .12, .022], .058, .052), ball([s * .117, .075, .044], .054), cone([s * .119, .075, .0], [s * .129, .056, -.118], .055, .047), ball([s * .130, .058, -.142], .040))
  const c = [s * .114, .305, .014]
  const rolled = p => hypot(hypot(p[0] - c[0], p[2] - c[2]) - .060, max(abs(p[1] - c[1]) - .012, 0)) - .011
  return p => smax(smin(shape(p), rolled(p), .012), .026 - p[1], .008)
})
const soles = both(s => {
  const a = cone([s * .117, 0, .050], [s * .129, 0, -.138], .053, .049)
  return p => { const flat = a([p[0], 0, p[2]]) - .006 + .0035 * sin(p[2] * 230) * (p[1] < .016 ? 1 : 0); return smax(flat, abs(p[1] - .021) - .021, .009) }
})
const palms = both(s => {
  const n = s < 0 ? 'L' : 'R', w = J['hand' + n], d = [s * S, -S, 0], palm = [-s * S, -S, 0]
  const put = (a, b, c) => [w[0] + d[0] * a + palm[0] * c, w[1] + d[1] * a + palm[1] * c, w[2] + b]
  const f = frame(w, d, [0, 0, 1], palm), slab = brick([.050, .041, .017], .015)
  const parts = [p => { const q = f(p); return slab([q[0] - .048, q[1] + .001, q[2]]) }, cone(put(-.045, 0, 0), put(.012, 0, 0), .037, .029)]
  for (const [z, l, r] of [[-.031, .070, .0112], [-.0105, .080, .0116], [.0105, .075, .0114], [.030, .060, .0104]]) {
    const a = put(.092, z, .000), b = put(.092 + l * .55, z * 1.02, .010), c = put(.092 + l * .93, z * 1.0, .030)
    parts.push(cone(a, b, r + .0012, r), cone(b, c, r, r * .86))
  }
  const t0 = put(.022, -.034, .006), t1 = put(.055, -.060, .018), t2 = put(.084, -.066, .030)
  parts.push(cone(t0, t1, .0155, .013), cone(t1, t2, .013, .0105))
  return blend(.011, ...parts)
})
// ------------------------------------------------------------------- head
const smoothing = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t) }
// The front of the face carries a picture (src/face.webp, fitted by face.py), so
// the shapes here only give it depth: features sit where the picture has them.
const EYE = [.0354, 1.6845, -.0650], EYE_R = .0165
const bow = p => [p[0], p[1] + .0012 * exp(-((p[0] / .004) ** 2)) + p[0] * p[0] * 1.6, p[2] - p[0] * p[0] * 9]
const upperLip = p => egg([0, 1.6092, -.0800], [.0295, .0046, .0098])(bow(p)), lowerLip = p => egg([0, 1.6002, -.0790], [.0250, .0064, .0104])(bow(p))
const lips = p => min(upperLip(p), lowerLip(p))
const headShape = blend(.034, egg([0, 1.694, .008], [.0762, .098, .098]), egg([0, 1.632, -.020], [.0590, .080, .067]), ball([0, 1.573, -.060], .0205),
  both(s => ball([s * .0480, 1.664, -.044], .0225)), both(s => ball([s * .0480, 1.597, -.010], .0195)), cone([0, 1.45, .014], [0, 1.60, .010], .055, .052))
const nose = blend(.010, cone([0, 1.698, -.0830], [0, 1.650, -.0995], .0078, .0100), ball([0, 1.6440, -.1015], .0108), both(s => ball([s * .0132, 1.6395, -.0900], .0084)))
const browBone = both(s => cone([s * .012, 1.7030, -.0835], [s * .050, 1.7030, -.0665], .0085, .0078))
const socket = both(s => egg([s * .0335, 1.6850, -.0940], [.0235, .0125, .0150]))
const ears = p => {
  const s = p[0] < 0 ? -1 : 1, q = [abs(p[0]) - .0815, p[1] - 1.668, p[2] - .010 - (p[1] - 1.67) * .25]
  return smax(egg([0, 0, 0], [.0105, .0285, .0175])([q[0] - q[2] * .30, q[1], q[2]]), -egg([.0095, .003, -.001], [.0065, .0175, .0105])([q[0] - q[2] * .30, q[1], q[2]]), .004)
}
const bareHead = p => {
  let d = smin(headShape(p), browBone(p), .016); d = smax(d, -socket(p), .012); d = smin(d, nose(p), .011)
  return d
}
const lids = p => hypot(abs(p[0]) - EYE[0], (p[1] - EYE[1]) * 1.12, p[2] - EYE[2]) - EYE_R
const face = p => smin(smin(smin(smin(bareHead(p), lids(p), .0110), ears(p), .007), upperLip(p), .0045), lowerLip(p), .0045)

// A short, trimmed beard drawn as a height line round the jaw: up to the
// sideburns, over the corners of the mouth to the moustache, a patch under the lip.
const ripple = p => .5 + .5 * sin(p[0] * 310 + p[1] * 130) * sin(p[1] * 260 - p[2] * 210)
const beardy = p => {
  const x = abs(p[0]), back = clamp((p[2] + .056) / .052, 0, 1)
  const top = 1.5890 + .052 * back ** 1.25 + .0075 * exp(-((x / .0070) ** 2)) + .0235 * exp(-(((x - .0372) / .0048) ** 2)) * (p[2] < -.03 ? 1 : 0)
  const jaw = min(top - p[1], p[1] - 1.545 - .034 * clamp((p[2] + .055) / .06, 0, 1))
  const along = x / .036, moustache = min((.0045 + .0008 * along) * (1 - .45 * min(1, along) ** 5) - abs(p[1] - 1.6188 + .0068 * along ** 1.8 + .0016 * exp(-((x / .004) ** 2))), .038 - x, -.05 - p[2])
  const sideburn = min(.0120 - abs(p[2] + .014), p[1] - 1.615, 1.725 - p[1], x - .045)
  return min(max(jaw, moustache, sideburn), .006 - p[2], lips(p) + .0006)
}
// Only the sides: at the front the picture already has a beard.
const beard = p => bareHead(p) + .0014 - (.0044 + .0010 * ripple(p)) * smoothing((beardy(p) + .0015) / .0110) * smoothing((p[2] + .062) / .040)

// Hair grows from a whorl at the back of the crown and falls away from it:
// forward into a loose fringe, over the tops of the ears, down to the nape.
const lockSeed = (() => { let a = 4211; return () => { a = (a * 16807) % 2147483647; return a / 2147483647 } })()
const some = (a, b) => a + (b - a) * lockSeed()
const HAIR_AT = [0, 1.708, .012], HAIR_R = [.0885, .116, .1060]
const WHORL = [.10, .944, .314], AHEAD = [0, .3156, -.9489]
const ASIDE = [WHORL[1] * AHEAD[2] - WHORL[2] * AHEAD[1], WHORL[2] * AHEAD[0] - WHORL[0] * AHEAD[2], WHORL[0] * AHEAD[1] - WHORL[1] * AHEAD[0]]
const fall = (u, a, lift) => { const s = sin(u), c = cos(u); return [0, 1, 2].map(i => HAIR_AT[i] + HAIR_R[i] * (1 + lift) * (c * WHORL[i] + s * (cos(a) * AHEAD[i] + sin(a) * ASIDE[i]))) }
const lowest = a => { const f = cos(a); return f > 0 ? 1.60 + .02 * f : 1.60 - .36 * f }
// Each strand is a flat, tapered ribbon with a little body, built directly
// instead of meshed, so it can come to a real point.
const STRANDS = []
function comb(a, from, to, {lift = .03, swell = .06, flick = .02, sway = 0, wave = 0, r = .003, flat = .55, sides = 3, rings = 8, start = .5} = {}) {
  const pts = [], ph = some(0, 6.3)
  for (let i = 0; i < rings; i++) { const t = i / (rings - 1); pts.push(fall(from + (to - from) * t, a + sway * t * t + wave * t * sin(t * 5.5 + ph), lift + swell * sin(PI * t * .92) + flick * t * t * t)) }
  STRANDS.push({pts, r, flat, sides, start})
}
// Clumps: strands that start apart and gather toward one tip.
function clump(a, from, to, n, wide, {r = .003, ...o}) {
  for (let k = 0; k < n; k++) {
    const off = n > 1 ? (k / (n - 1) - .5) * wide : 0
    comb(a + off, from + some(-.07, .07), to + some(-.12, .06), {...o, swell: o.swell + some(-.018, .018), flick: o.flick + some(-.03, .04), sway: o.sway - off * .75 + some(-.12, .12), wave: some(-1, 1) * (o.wild || .05), r: r * some(.75, 1.2)})
  }
}
for (let i = 0; i < 122; i++) {
  const a = i * 2.39996 + some(-.2, .2), layer = i / 122, from = some(.0, .22) + layer * 1.02, end = lowest(a), ahead = cos(a)
  if (ahead > .66 && layer > .40) continue
  const top = 1 - layer
  clump(a, from, min(end + some(-.14, .12), from + some(.50, .95)), 5, some(.22, .46), {lift: some(-.005, .05), swell: some(.02, .10) + .15 * top * some(.1, 1), flick: some(-.06, .20) * (.6 + .5 * top), sway: some(-.95, .95), wild: .11, r: some(.0028, .0042)})
}
// Under-layer that closes the front, then the fringe itself: parted loosely off
// the middle, long to either side, broken and swept across between.
for (let i = 0; i < 26; i++) { const a = -1.15 + i * .092; clump(a + some(-.04, .04), some(.55, .85), 1.40 + .16 * abs(a) + some(-.08, .10), 4, .20, {lift: .015, swell: some(.03, .08), flick: some(-.02, .03), sway: some(-.35, .45), wild: .09, r: .0032}) }
for (const [a, from, to, sway, n, r] of [[-1.10, .50, 1.78, .05, 6, .0036], [-.95, .30, 1.86, .24, 5, .0036], [-.80, .52, 1.90, -.20, 5, .0034], [-.66, .24, 1.86, .32, 5, .0034], [-.52, .46, 1.80, -.12, 4, .0032], [-.38, .20, 1.76, .40, 4, .0032], [-.24, .42, 1.70, .34, 5, .0030], [-.10, .16, 1.72, .44, 4, .0030],
  [.04, .38, 1.66, .30, 5, .0030], [.16, .14, 1.70, .42, 4, .0030], [.28, .40, 1.72, -.14, 5, .0032], [.42, .20, 1.76, .30, 5, .0034], [.56, .46, 1.80, .16, 5, .0034], [.70, .24, 1.84, -.16, 5, .0036], [.86, .50, 1.80, .10, 5, .0036], [1.04, .30, 1.76, -.10, 6, .0036]])
  clump(a, from, to, n, .24, {lift: .04, swell: some(.08, .19), flick: some(-.05, .0), sway, wild: .10, r})
// Loose strands that never lie down.
for (let i = 0; i < 90; i++) {
  const a = some(0, 6.283), from = some(.02, 1.2), ahead = cos(a) > .6
  comb(a, from, from + some(.35, .8), {lift: .02, swell: some(.05, .17), flick: ahead ? some(.0, .10) : some(.08, .36), sway: some(-1.1, 1.1), wave: some(-.2, .2), r: some(.0009, .0016), flat: .8, start: .8})
}
for (const [a, to, sway] of [[-.80, 2.00, .26], [-.62, 1.96, -.24], [-.46, 1.92, .22], [-.26, 1.82, .28], [-.08, 1.76, -.22], [.14, 1.78, -.26], [.30, 1.84, .22], [.52, 1.88, .26], [.82, 1.94, -.22]]) comb(a, .8, to, {lift: .05, swell: .08, flick: -.025, sway, wave: .10, r: .0014, flat: .8, start: .8})
// Tufts that stand up off the crown.
for (const [a, from, lean, n] of [[2.3, .10, .35, 5], [.55, .34, .30, 4], [-.75, .30, .34, 5], [-2.4, .24, .4, 4], [1.5, .40, .36, 4]]) clump(a, from, from + lean * 1.3, n + 2, .34, {lift: .02, swell: .16, flick: .24, sway: some(-.9, .9), wild: .22, r: .0023})
// Short hair down to the nape.
for (let i = 0; i < 22; i++) { const a = 1.75 + i * .133, end = lowest(a); clump(a + some(-.05, .05), end - some(.45, .65), end + some(.0, .10), 4, .24, {lift: .0, swell: some(.02, .05), flick: some(-.01, .05), sway: some(-.3, .3), wild: .08, r: .0030}) }

function weave() {
  const verts = [], normals = [], shades = [], tris = []
  const unit = v => { const l = hypot(...v) || 1; return v.map(x => x / l) }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  for (const {pts, r, flat, sides, start} of STRANDS) {
    const base = verts.length, n = pts.length
    pts.forEach((p, i) => {
      const t = i / (n - 1), along = unit(pts[min(n - 1, i + 1)].map((v, c) => v - pts[max(0, i - 1)][c])), out = unit(p.map((v, c) => (v - HAIR_AT[c]) / HAIR_R[c] ** 2)), side = unit(cross(along, out)), up = cross(side, along)
      const w = r * (t < .4 ? start + (1 - start) * t / .4 : 1 - .94 * ((t - .4) / .6) ** 1.6)
      for (let k = 0; k < sides; k++) {
        const q = k / sides * 2 * PI, c = cos(q), e = sin(q)
        verts.push(p.map((v, m) => v + side[m] * c * w + up[m] * e * w * flat)); normals.push(unit(p.map((_, m) => side[m] * c * .5 + up[m] * e * .32 + out[m] * .8)))
        shades.push((.42 + .58 * smoothing(t * 1.5)) * (.80 + .20 * e))
        if (i) { const a = base + (i - 1) * sides + k, b = base + (i - 1) * sides + (k + 1) % sides; tris.push(a, a + sides, b, b, a + sides, b + sides) }
      }
    })
  }
  return {verts, normals, shades, tris}
}
const hairCap = egg(HAIR_AT, HAIR_R.map(r => r * .985))
const hairline = p => p[1] - (p[2] < -.02 ? 1.757 - (p[2] + .10) * .72 : max(1.699 - (p[2] + .02) * .66, 1.618))
const hair = p => hairCap(p) + .0012 * sin(p[0] * 330) * sin(p[2] * 300) + .0135 * (1 - smoothing(hairline(p) / .024))
const earbud = blend(.004, ball([-.0838, 1.664, -.005], .0080), cone([-.0872, 1.664, -.009], [-.0840, 1.636, -.018], .0044, .0036))
// The scarf, bunched loose around the neck where the streamers tie on.
const scarf = p => {
  const a = atan2(p[2] - .010, p[0]), r = hypot(p[0] / 1.04, p[2] - .010)
  const roll = (y, R, t, k) => hypot(r - R - .003 * sin(a * k), (p[1] - y - p[2] * -.16 - .004 * sin(a * k * .5 + 1.2)) * .82) - t
  return smin(roll(1.488, .069, .0145, 6), roll(1.512, .0645, .0120, 8), .007)
}
const skin = (f, t, w, plane) => p => { const x = max(abs(f(p) - t * .3) - t * .35, 0), y = max(abs(plane(p)) - w + t * .45, 0); return hypot(x, y) - t * .45 }
const wear = p => min(jacketBody(p), legs(p))
const harness = p => {
  const x = abs(p[0]), front = p[2] < 0
  const shoulderStrap = skin(wear, .015, .0165, q => (front ? x * .92 - .052 - (1.40 - q[1]) * .20 : x * .9 - .030 - (q[1] - 1.22) * .28))(p)
  const strap = smax(smax(shoulderStrap, 1.03 - p[1], .006), x - .135, .006)
  const belt = max(skin(wear, .016, .019, q => q[1] - 1.005 + q[2] * .06)(p), x - .2)
  const chest = max(skin(wear, .015, .0125, q => q[1] - 1.292)(p), x - .078, p[2])
  const thigh = max(skin(legs, .014, .0145, q => q[1] - .80 - abs(q[0]) * .35)(p), .02 - x)
  return min(strap, belt, chest, thigh)
}
const satchel = p => {
  const q = [p[0], p[1] - 1.155, p[2] - .150]
  const c = cos(.10), s = sin(.10), r = [q[0], q[1] * c - q[2] * s, q[1] * s + q[2] * c]
  const bag = brick([.098, .078, .046], .026)(r), flap = brick([.103, .046, .020], .014)([r[0], r[1] - .036, r[2] - .038])
  return smin(bag, flap, .005)
}
const reels = [-1, 1].map(s => {
  const n = s < 0 ? 'L' : 'R', e = J['fore' + n], d = [s * S, -S, 0], out = [s * S, S, 0], c = on(s, .60)
  const f = frame([c[0] + out[0] * .044, c[1] + out[1] * .044, c[2]], [0, 0, 1], d, out)
  const guard = (() => { const a = on(s, .40), b = on(s, .92); return cone(a, b, .0505, .043) })()
  const shell = p => { const q = [p[0] - e[0], p[1] - e[1], p[2] - e[2]], t = (q[0] * d[0] + q[1] * d[1]) / .262, side = q[0] * out[0] + q[1] * out[1]; return smax(smax(guard(p), abs(t - .66) * .262 - .066, .010), -.012 - side, .012) }
  return {shell, plates: p => { const q = f(p); return min(disc(.041, .0055, .003)([abs(q[0]) - .0215, q[1], q[2]]), disc(.012, .032, .003)(q)) },
    spool: p => disc(.030, .019, .004)(f(p)) + .0016 * sin(f(p)[0] * 900), muzzle: cone([c[0] + out[0] * .050 + d[0] * .036, c[1] + out[1] * .050 + d[1] * .036, c[2]], [c[0] + out[0] * .040 + d[0] * .092, c[1] + out[1] * .040 + d[1] * .092, c[2]], .012, .008)}
})
const reel = k => p => reels[p[0] < 0 ? 0 : 1][k](p)

// ---------------------------------------------------------------- palette
// Each vertex names two palette slots and the signed distance to the border
// between them. Interpolating a distance keeps piping crisp at any triangle
// size. Interpolating colours would smear it.
const SHELL = 0, INK = 1, CORAL = 2, SLATE = 3, BRASS = 4, HIDE = 5, LENS = 6, SOLE = 7
const SKIN = 8, HAIR = 9, WHITE = 10 // the same under every rig
const all = 'hips spine chest neck head'.split(' ')
const limb = (...k) => k.flatMap(n => [n + 'L', n + 'R'])
const yoke = p => { const x = abs(p[0]); return (p[1] - (p[2] < 0 ? 1.375 : 1.30) - max(0, x - .02) * (p[2] < 0 ? -.42 : .28)) }
const GROUPS = [
  {name: 'trousers', f: trousers, a: SLATE, b: CORAL, cell: .0138, box: [-.22, .20, -.16, .22, 1.10, .17], bones: ['hips', 'spine', ...limb('leg', 'shin', 'foot')],
    cut: p => .0085 - abs(p[2] - .004 - (p[1] < .52 ? (.52 - p[1]) * .05 : 0)) - (abs(p[0]) < .11 ? .05 : 0)},
  {name: 'jacket', f: jacket, a: SHELL, b: INK, cell: .0128, box: [-.62, .98, -.17, .62, 1.62, .17], bones: ['spine', 'chest', 'neck', 'hips', ...limb('arm', 'fore')],
    cut: p => max(min(yoke(p), .205 - abs(p[0])), 1.030 - p[1], .0062 - abs(p[0] - .004) - (p[2] > 0 ? 1 : 0), abs(p[0]) > .37 ? .011 - abs((abs(p[0]) - .172 + 1.425 - p[1]) * S - .400) : -1)},
  {name: 'collar', f: collar, a: INK, b: CORAL, cell: .0062, box: [-.13, 1.43, -.13, .13, 1.62, .15], bones: ['chest', 'neck'],
    cut: p => .007 - abs(p[1] - 1.531 + p[2] * .24)},
  {name: 'boots', f: boots, a: INK, b: CORAL, cell: .0112, box: [-.20, .015, -.21, .20, .34, .12], bones: limb('shin', 'foot'), cut: p => .012 - abs(p[1] - .305)},
  {name: 'soles', f: soles, a: SOLE, b: CORAL, cell: .0090, box: [-.20, -.01, -.21, .20, .055, .12], bones: limb('foot'), cut: p => p[2] - .055},
  {name: 'gloves', f: palms, a: INK, b: CORAL, cell: .0066, box: [-.68, .82, -.10, .68, 1.14, .08], bones: limb('fore', 'hand', 'fing'), cut: p => -1},
  // The front of the face is meshed much finer than the rest of the head.
  {name: 'head', f: face, a: SKIN, b: HAIR, cell: .0054, box: [-.100, 1.49, -.130, .100, 1.80, .115], bones: ['head', 'neck'], under: [hair, beard], keep: p => !(abs(p[0]) < .064 && p[1] > 1.587 && p[1] < 1.722 && p[2] < -.044), cut: p => beardy(p) - .0030},
  {name: 'face', f: face, a: SKIN, b: HAIR, cell: .0027, box: [-.070, 1.581, -.130, .070, 1.728, -.036], bones: ['head', 'neck'], cut: p => beardy(p) - .0030},
  {name: 'beard', f: beard, a: SKIN, b: HAIR, cell: .0040, box: [-.090, 1.525, -.110, .090, 1.735, .030], bones: ['head', 'neck'], keep: p => beardy(p) > -.004 && p[2] > -.066, cut: p => beardy(p) - .0020},
  {name: 'hair', f: hair, a: SKIN, b: HAIR, cell: .0074, box: [-.115, 1.58, -.120, .115, 1.85, .145], bones: ['head'], rigid: true, keep: p => hairline(p) > -.004, cut: p => hairline(p) - .009},
  {name: 'strands', strands: true, f: hair, a: HAIR, b: HAIR, box: [0, 0, 0, 0, 0, 0], bones: ['head'], rigid: true, cut: () => -1},
  {name: 'earbud', f: earbud, a: WHITE, b: WHITE, cell: .0030, box: [-.102, 1.63, -.026, -.074, 1.682, .010], bones: ['head'], rigid: true, glow: .5, cut: () => -1},
  {name: 'scarf', f: scarf, a: CORAL, b: INK, cell: .0068, box: [-.105, 1.46, -.10, .105, 1.575, .12], bones: ['neck', 'chest'], cut: () => -1},
  {name: 'harness', f: harness, a: HIDE, b: BRASS, cell: .0076, box: [-.24, .72, -.20, .24, 1.52, .19], bones: ['hips', 'spine', 'chest', ...limb('leg')],
    cut: p => p[2] < 0 ? max(.024 - max(abs(p[0]), abs(p[1] - 1.012) * 1.2), .016 - max(abs(p[0]), abs(p[1] - 1.292))) : -1},
  {name: 'satchel', f: satchel, a: CORAL, b: SHELL, cell: .0080, box: [-.13, 1.05, .07, .13, 1.27, .23], bones: ['spine'], rigid: true, cut: p => p[2] > .17 ? .011 - abs(p[1] - 1.155) : -1},
  {name: 'guards', f: reel('shell'), a: INK, b: SHELL, cell: .0072, box: [-.62, .95, -.09, .62, 1.30, .09], bones: limb('fore'), rigid: true, cut: () => -1},
  {name: 'reels', f: reel('plates'), a: BRASS, b: INK, cell: .0056, box: [-.62, .95, -.07, .62, 1.30, .07], bones: limb('fore'), rigid: true,
    cut: p => -1},
  {name: 'spools', f: reel('spool'), a: CORAL, b: CORAL, cell: .0056, box: [-.62, .95, -.07, .62, 1.30, .07], bones: limb('fore'), rigid: true, cut: () => -1},
  {name: 'muzzles', f: reel('muzzle'), a: LENS, b: LENS, cell: .0050, box: [-.66, .92, -.05, .66, 1.26, .05], bones: limb('fore'), rigid: true, cut: () => -1}
]

// ----------------------------------------------------------- surface nets
function mesh({f, cell: h, box}) {
  const n = [0, 1, 2].map(i => Math.ceil((box[i + 3] - box[i]) / h) + 2), [nx, ny, nz] = n
  const id = (i, j, k) => i + nx * (j + ny * k), d = new Float32Array(nx * ny * nz).fill(9)
  const P = (i, j, k) => [box[0] + i * h, box[1] + j * h, box[2] + k * h]
  // Coarse pass first. Fine samples are only taken near the surface.
  const q = 4
  for (let k = 0; k < nz; k += q) for (let j = 0; j < ny; j += q) for (let i = 0; i < nx; i += q) {
    const c = f(P(i + 1.5, j + 1.5, k + 1.5))
    if (abs(c) > h * q * 1.7) { if (c < 0) for (let c2 = k; c2 < min(nz, k + q); c2++) for (let b = j; b < min(ny, j + q); b++) for (let a = i; a < min(nx, i + q); a++) d[id(a, b, c2)] = -9; continue }
    for (let c2 = k; c2 < min(nz, k + q); c2++) for (let b = j; b < min(ny, j + q); b++) for (let a = i; a < min(nx, i + q); a++) d[id(a, b, c2)] = f(P(a, b, c2))
  }
  const verts = [], cellVertex = new Int32Array(nx * ny * nz).fill(-1), tris = []
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0
    const v = []
    for (let c = 0; c < 8; c++) { v[c] = d[id(i + (c & 1), j + (c >> 1 & 1), k + (c >> 2))]; if (v[c] < 0) mask |= 1 << c }
    if (!mask || mask === 255) continue
    const s = [0, 0, 0]; let m = 0
    for (let c = 0; c < 8; c++) for (const b of [1, 2, 4]) {
      if (c & b) continue
      const e = c | b
      if ((v[c] < 0) === (v[e] < 0)) continue
      const t = clamp(v[c] / (v[c] - v[e]), 0, 1)
      s[0] += (c & 1) + (b === 1 ? t : 0); s[1] += (c >> 1 & 1) + (b === 2 ? t : 0); s[2] += (c >> 2) + (b === 4 ? t : 0); m++
    }
    cellVertex[id(i, j, k)] = verts.length; verts.push(P(i + s[0] / m, j + s[1] / m, k + s[2] / m))
  }
  const quad = (a, b, c, e, flip) => { if (min(a, b, c, e) < 0) return; if (flip) tris.push(a, c, b, a, e, c); else tris.push(a, b, c, a, c, e) }
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const o = d[id(i, j, k)] < 0
    const x = d[id(i + 1, j, k)] < 0, y = d[id(i, j + 1, k)] < 0, z = d[id(i, j, k + 1)] < 0
    const V = (a, b, c) => cellVertex[id(a, b, c)]
    if (o !== x) quad(V(i, j - 1, k - 1), V(i, j, k - 1), V(i, j, k), V(i, j - 1, k), !o)
    if (o !== y) quad(V(i - 1, j, k - 1), V(i - 1, j, k), V(i, j, k), V(i, j, k - 1), !o)
    if (o !== z) quad(V(i - 1, j - 1, k), V(i, j - 1, k), V(i, j, k), V(i - 1, j, k), !o)
  }
  return {verts, tris}
}
const grad = (f, p, e = .0016) => {
  const g = [f([p[0] + e, p[1], p[2]]) - f([p[0] - e, p[1], p[2]]), f([p[0], p[1] + e, p[2]]) - f([p[0], p[1] - e, p[2]]), f([p[0], p[1], p[2] + e]) - f([p[0], p[1], p[2] - e])]
  const l = hypot(...g) || 1; return [g[0] / l, g[1] / l, g[2] / l]
}
const segment = (p, a, b) => {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], q = [p[0] - a[0], p[1] - a[1], p[2] - a[2]], t = clamp((q[0] * d[0] + q[1] * d[1] + q[2] * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2), 0, 1)
  return hypot(q[0] - d[0] * t, q[1] - d[1] * t, q[2] - d[2] * t)
}
function weigh(p, g) {
  const list = []
  for (const n of g.bones) {
    const s = n.at(-1) === 'L' ? -1 : n.at(-1) === 'R' ? 1 : 0
    if (s && p[0] * s < -.004) continue
    if (/^(arm|fore)/.test(n) && abs(p[0]) < .085) continue
    const [a, b, r] = REACH[n]; list.push([BONES.indexOf(n), segment(p, a, b) - r])
  }
  if (!list.length) list.push([BONES.indexOf(g.bones[0]), 0])
  list.sort((a, b) => a[1] - b[1])
  if (g.rigid) return [[list[0][0], 255], [0, 0], [0, 0], [0, 0]]
  const top = list.slice(0, 4), w = top.map(l => exp(-(l[1] - top[0][1]) / .021)), t = w.reduce((a, b) => a + b, 0)
  const out = top.map((l, i) => [l[0], Math.round(w[i] / t * 255)])
  while (out.length < 4) out.push([0, 0])
  out[0][1] += 255 - out.reduce((a, b) => a + b[1], 0)
  return out
}

const fields = GROUPS.map(g => g.f), whole = (p, box) => { let d = 9; for (let i = 0; i < GROUPS.length; i++) { const b = GROUPS[i].box; if (p[0] < b[0] - .1 || p[0] > b[3] + .1 || p[1] < b[1] - .1 || p[1] > b[4] + .1 || p[2] < b[2] - .1 || p[2] > b[5] + .1) continue; d = min(d, fields[i](p)) } return d }
const V = [], N = [], A = [], K = [], I = []
for (const g of GROUPS) {
  if (g.strands) {
    const {verts, normals, shades, tris} = weave(), base = V.length
    verts.forEach((p, i) => { V.push(p); N.push(normals[i]); A.push([Math.round(255 * shades[i]), g.a, g.b, 129]); K.push(weigh(p, g)) })
    for (const t of tris) I.push(base + t)
    console.log(g.name.padEnd(9), verts.length, 'vertices', tris.length / 3, 'triangles'); continue
  }
  let {verts, tris} = mesh(g); const base = V.length
  if (g.keep) {
    const map = new Map(), keep = [], kept = [], ok = verts.map(g.keep)
    for (let i = 0; i < tris.length; i += 3) if (ok[tris[i]] || ok[tris[i + 1]] || ok[tris[i + 2]]) for (let c = 0; c < 3; c++) { const v = tris[i + c]; if (!map.has(v)) { map.set(v, kept.length); kept.push(verts[v]) } keep.push(map.get(v)) }
    verts = kept; tris = keep
  }
  if (g.under) { // skin buried under hair moves with it, so it is never seen
    const deep = verts.map(p => g.under.some(f => f(p) < -.0045)), keep = [], map = new Map(), kept = []
    for (let i = 0; i < tris.length; i += 3) if (!(deep[tris[i]] && deep[tris[i + 1]] && deep[tris[i + 2]])) for (let c = 0; c < 3; c++) { const v = tris[i + c]; if (!map.has(v)) { map.set(v, kept.length); kept.push(verts[v]) } keep.push(map.get(v)) }
    verts = kept; tris = keep
  }
  for (let p of verts) {
    for (let i = 0; i < 3; i++) { const d = g.f(p), n = grad(g.f, p); p = [p[0] - n[0] * d * .8, p[1] - n[1] * d * .8, p[2] - n[2] * d * .8] }
    const n = grad(g.f, p, .0022)
    let shade = 0, k = 1
    for (const h of [.008, .02, .045, .09]) { shade += k * max(0, h - whole([p[0] + n[0] * h, p[1] + n[1] * h, p[2] + n[2] * h])) / h; k *= .72 }
    V.push(p); N.push(n); A.push([Math.round(255 * max(g.glow || 0, clamp(1 - shade * .42, .12, 1))), g.a, typeof g.b === 'function' ? g.b(p) : g.b, Math.round(clamp(g.cut(p) / .03, -1, 1) * 127) & 255]); K.push(weigh(p, g))
  }
  for (const t of tris) I.push(base + t)
  console.log(g.name.padEnd(9), verts.length, 'vertices', tris.length / 3, 'triangles')
}
const Index = V.length > 65535 ? Uint32Array : Uint16Array

// header: counts and bones as JSON, then packed planes
const nv = V.length, head = Buffer.from(JSON.stringify({vertices: nv, indices: I.length, wide: Index === Uint32Array, bones: BONES.map(n => ({name: n, parent: PARENT[n], at: J[n].map(x => +x.toFixed(4))}))}))
const pos = new Int16Array(nv * 3), nor = new Int8Array(nv * 3), attr = new Uint8Array(nv * 4), si = new Uint8Array(nv * 4), sw = new Uint8Array(nv * 4)
V.forEach((p, i) => { for (let c = 0; c < 3; c++) { pos[i * 3 + c] = Math.round(p[c] * 16000); nor[i * 3 + c] = Math.round(N[i][c] * 127) } attr.set(A[i], i * 4); K[i].forEach(([b, w], c) => { si[i * 4 + c] = b; sw[i * 4 + c] = w }) })
const pad = b => Buffer.concat([b, Buffer.alloc((4 - b.length % 4) % 4)])
const size = Buffer.alloc(4); size.writeUInt32LE(pad(head).length)
const raw = Buffer.concat([size, pad(head), ...[pos, nor, attr, si, sw, Index.from(I)].map(a => pad(Buffer.from(a.buffer, a.byteOffset, a.byteLength)))])
const out = deflateSync(raw, {level: 9})
writeFileSync(new URL('../src/tern.bin', import.meta.url), out)
console.log('total', nv, 'vertices', I.length / 3, 'triangles', Math.round(out.length / 1024), 'KiB')
