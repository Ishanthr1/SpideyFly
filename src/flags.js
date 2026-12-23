// The international code of signals, drawn from primitives. The whole
// interface is made of these.
export const C = {red: '#D8232A', yellow: '#FFC72C', blue: '#1446A0', white: '#FFFFFF', ink: '#111319'}
const {red: R, yellow: Y, blue: B, white: W, ink: K} = C
const rows = (...c) => (g, w, h) => c.forEach((f, i) => { g.fillStyle = f; g.fillRect(0, h * i / c.length, w, h / c.length + 1) })
const cols = (...c) => (g, w, h) => c.forEach((f, i) => { g.fillStyle = f; g.fillRect(w * i / c.length, 0, w / c.length + 1, h) })
const fill = (g, w, h, c) => { g.fillStyle = c; g.fillRect(0, 0, w, h) }
const poly = (g, c, p) => { g.fillStyle = c; g.beginPath(); p.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.fill() }
const cross = (a, b, t) => (g, w, h) => { fill(g, w, h, a); g.fillStyle = b; g.fillRect(w / 2 - h * t / 2, 0, h * t, h); g.fillRect(0, h / 2 - h * t / 2, w, h * t) }
const saltire = (a, b, t) => (g, w, h) => { fill(g, w, h, a); g.strokeStyle = b; g.lineWidth = h * t; g.beginPath(); g.moveTo(-9, -9 * h / w); g.lineTo(w + 9, h + 9 * h / w); g.moveTo(w + 9, -9 * h / w); g.lineTo(-9, h + 9 * h / w); g.stroke() }
const inset = (...c) => (g, w, h) => c.forEach((f, i) => { const k = i / c.length / 2 * 1.25; g.fillStyle = f; g.fillRect(w * k, h * k, w * (1 - 2 * k), h * (1 - 2 * k)) })
const checks = (a, b, n) => (g, w, h) => { fill(g, w, h, a); g.fillStyle = b; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if ((i + j) % 2) g.fillRect(w * i / n, h * j / n, w / n + .5, h / n + .5) }
const DRAW = {
  A: cols(W, B), B: (g, w, h) => fill(g, w, h, R), C: rows(B, W, R, W, B), D: rows(Y, B, B, Y), E: rows(B, R), F: (g, w, h) => { fill(g, w, h, W); poly(g, R, [[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]]) },
  G: cols(Y, B, Y, B, Y, B), H: cols(W, R), I: (g, w, h) => { fill(g, w, h, Y); g.fillStyle = K; g.beginPath(); g.arc(w / 2, h / 2, h * .24, 0, 7); g.fill() }, J: rows(B, W, B), K: cols(Y, B),
  L: (g, w, h) => { fill(g, w, h, Y); g.fillStyle = K; g.fillRect(w / 2, 0, w / 2, h / 2); g.fillRect(0, h / 2, w / 2, h / 2) }, M: saltire(B, W, .2), N: checks(W, B, 4), O: (g, w, h) => { fill(g, w, h, R); poly(g, Y, [[0, 0], [0, h], [w, h]]) },
  P: (g, w, h) => { fill(g, w, h, B); g.fillStyle = W; g.fillRect(w * .31, h * .31, w * .38, h * .38) }, Q: (g, w, h) => fill(g, w, h, Y), R: cross(R, Y, .22), S: (g, w, h) => { fill(g, w, h, W); g.fillStyle = B; g.fillRect(w * .31, h * .31, w * .38, h * .38) },
  T: cols(R, W, B), U: (g, w, h) => { fill(g, w, h, W); g.fillStyle = R; g.fillRect(0, 0, w / 2, h / 2); g.fillRect(w / 2, h / 2, w / 2, h / 2) }, V: saltire(W, R, .2), W: inset(B, W, R), X: cross(W, B, .24),
  Y: (g, w, h) => { fill(g, w, h, Y); g.strokeStyle = R; g.lineWidth = h * .145; for (let i = -5; i < 9; i++) { g.beginPath(); g.moveTo(w * i / 5, -4); g.lineTo(w * i / 5 - h - 8, h + 4); g.stroke() } },
  Z: (g, w, h) => { poly(g, Y, [[0, 0], [w, 0], [w / 2, h / 2]]); poly(g, B, [[w, 0], [w, h], [w / 2, h / 2]]); poly(g, R, [[w, h], [0, h], [w / 2, h / 2]]); poly(g, K, [[0, h], [0, 0], [w / 2, h / 2]]) }
}
const TAILS = {A: 1, B: 1}
const cache = new Map()
export function flagImage(id) {
  if (cache.has(id)) return cache.get(id)
  const c = document.createElement('canvas'); c.width = 192; c.height = 160
  const g = c.getContext('2d'); (DRAW[id] || DRAW.Q)(g, 192, 160)
  if (TAILS[id]) { g.globalCompositeOperation = 'destination-out'; poly(g, '#000', [[193, 0], [140, 80], [193, 160]]) }
  cache.set(id, c); return c
}
export const flagURL = id => flagImage(id).toDataURL()

// Draw a flag as cloth. x,y is the top of the hoist edge. wind 0..1 lifts it
// from hanging limp to streaming flat.
export function drawFlag(g, id, x, y, w, h, wind, time, options = {}) {
  const img = flagImage(id), dir = options.flip ? -1 : 1, ratio = g.getTransform().a || 1, seed = options.seed || 0
  const droop = (1 - wind) * .85, run = Math.cos(droop) * (.25 + .75 * wind), fall = Math.sin(droop), amp = h * (.05 + .06 * wind), rate = time * (4 + 7 * wind)
  // One column per device pixel, so neighbouring slices never overlap or gap.
  const px = 1 / ratio, n = Math.max(3, Math.round(w * run * ratio)), x0 = Math.round(x * ratio) / ratio, sw = img.width / n
  g.save(); g.globalAlpha *= options.alpha ?? 1
  for (let i = 0; i < n; i++) {
    const u = (i + .5) / n, at = u * 7.5 - rate + seed, wave = Math.sin(at) * amp * u, slope = Math.cos(at) * u, cx = dir > 0 ? x0 + i * px : x0 - (i + 1) * px, cy = y + fall * w * u + wave
    g.drawImage(img, sw * i, 0, sw, img.height, cx, cy, px, h)
    if (TAILS[id] && u > .72) continue
    const s = slope * .20 * (.4 + wind) + (1 - run) * .08
    g.fillStyle = s > 0 ? `rgba(8,12,32,${Math.min(.34, s).toFixed(3)})` : `rgba(255,255,255,${Math.min(.2, -s).toFixed(3)})`
    g.fillRect(cx, cy, px, h)
  }
  g.restore()
}
export function rope(g, points, width = 4, color = '#F3E9D2', dark = '#8A7650') {
  g.lineJoin = g.lineCap = 'round'
  const path = () => { g.beginPath(); points.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.stroke() }
  g.strokeStyle = 'rgba(10,14,28,.55)'; g.lineWidth = width + 3; path()
  g.strokeStyle = color; g.lineWidth = width; path()
  g.strokeStyle = dark; g.lineWidth = Math.max(1, width * .3); g.setLineDash([width * .9, width * 1.1]); path(); g.setLineDash([])
}
