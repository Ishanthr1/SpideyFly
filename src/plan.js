import {rng, clamp} from './util.js'

// The layout of Merrow. Pure data: no meshes and no DOM, so tests can walk the
// same streets the player swings through. Metres, Y up, north is -Z.
//
//   harbour (z > 420)   quays, cranes, the tall ship, the Strand bridge
//   canal   (|x| < 17)  runs the full length of town under eleven bridges
//   blocks  72 m pitch  52 m block + 20 m street
export const WATER = -3.2
export const CANAL = 17
export const SHORE = 420
export const EDGE = {x: 548, north: -548, south: 760}
export const PITCH = 72, BLOCK = 52, COLS = 7, ROWS = 13, X0 = 29
export const LAND = {minX: -640, maxX: 640, north: -660}

export const isLand = (x, z) => Math.abs(x) >= CANAL && z <= SHORE

// Glazed tile. Every facade draws from these, grouped by district.
export const TILE = {
  coral: 0xe2664f, brick: 0xb5533f, butter: 0xe9cd94, cream: 0xf2e6cf, jade: 0x3f9e86,
  mint: 0xa5d1bd, teal: 0x1f6f78, sky: 0x8dbdd0, cobalt: 0x2f5da8, plum: 0x74476b,
  rose: 0xe3a59b, slate: 0x5b6b78, chalk: 0xdfe3de, ochre: 0xcf8f3a, ink: 0x27323e
}

// Facade grammar used by the shader in facade.js.
export const STYLE = {pier: 0, glass: 1, punched: 2, loft: 3, ribbon: 4, plain: 5}

const districts = {
  exchange: {styles: [0, 1, 4, 0, 1], tints: ['teal', 'cream', 'coral', 'sky', 'jade', 'cobalt', 'chalk', 'butter']},
  lantern: {styles: [2, 0, 4, 2], tints: ['coral', 'butter', 'rose', 'mint', 'plum', 'cream', 'teal']},
  netloft: {styles: [3, 2, 3, 2], tints: ['brick', 'ochre', 'rose', 'cream', 'mint', 'cobalt']},
  loom: {styles: [3, 2, 4, 0], tints: ['brick', 'slate', 'butter', 'jade', 'cream', 'ochre']},
  terrace: {styles: [2, 0, 4, 1], tints: ['cream', 'mint', 'sky', 'butter', 'coral', 'jade', 'chalk']}
}

function districtAt(x, z) {
  if (Math.hypot(x - 120, z + 96) < 190) return 'exchange'
  if (x > 150 && z > 130) return 'netloft'
  if (z < -330) return 'loom'
  if (x < -30 && z > 40) return 'lantern'
  return 'terrace'
}

function heightAt(x, z, random) {
  const a = Math.hypot(x - 125, z + 100), b = Math.hypot(x + 300, z + 330), c = Math.hypot(x + 180, z - 250)
  const base = 30 + 112 * Math.exp(-((a / 165) ** 2)) + 52 * Math.exp(-((b / 130) ** 2)) + 34 * Math.exp(-((c / 140) ** 2))
  const spread = .68 + .72 * random() ** 1.3
  return base * spread
}

export function makePlan(seed = 20417) {
  const random = rng(seed)
  const parts = []       // facade boxes: rendered with windows, solid
  const boxes = []       // plain boxes: {x,y,z,w,h,d,color,yaw?,solid,layer}
  const cylinders = []   // {x,y,z,r,h,color,top?}
  const prisms = []      // pitched roofs
  const perches = []     // points Tern can zip to and stand on
  const lamps = [], trees = [], awnings = [], tanks = [], signs = [], buildings = []
  const bunting = [], cables = [], ships = [], sails = []
  const box = (x, y, z, w, h, d, color, extra = {}) => {
    const b = {x, y, z, w, h, d, color, solid: true, layer: 'far', ...extra}
    boxes.push(b); return b
  }
  const perch = (x, y, z, kind = 'roof') => perches.push({x, y, z, kind})

  const parkCell = (side, c, r) => side < 0 && (c === 2 || c === 3) && r >= 4 && r <= 6
  const plazaCell = (side, c, r) => side > 0 && c === 1 && r === 6

  // One building on a rectangular lot. Boxes stack from the ground up; the
  // roof of each becomes somewhere to land.
  function building(x, z, w, d, side, forced) {
    const cx = x + w / 2, cz = z + d / 2
    const area = districts[districtAt(cx, cz)], zone = districtAt(cx, cz)
    let h = forced?.h ?? heightAt(cx, cz, random)
    if (zone === 'netloft') h = random.range(13, 27)
    const thin = Math.min(w, d)
    h = clamp(h, 11, thin * 7.5)
    const style = forced?.style ?? random.pick(area.styles)
    const tint = forced?.tint ?? TILE[random.pick(area.tints)]
    const accent = TILE[random.pick(['cream', 'coral', 'butter', 'teal', 'ink', 'jade'])]
    const floor = style === 3 ? 4.6 : style === 1 ? 3.8 : 3.5
    const id = buildings.length
    const b = {id, x: cx, z: cz, w, d, h: 0, zone, tint, style, tops: []}
    buildings.push(b)
    const shop = zone !== 'loom'
    const part = (px, py, pz, pw, ph, pd, st = style, opts = {}) => {
      ph = Math.max(floor, Math.round(ph / floor) * floor)
      parts.push({x: px, y: py + ph / 2, z: pz, w: pw, h: ph, d: pd, style: st, tint, accent, floor,
        seed: random(), shop: py === 0 && shop ? 1 : 0, building: id, ...opts})
      b.tops.push({x: px, y: py + ph, z: pz, w: pw, d: pd})
      b.h = Math.max(b.h, py + ph)
      return py + ph
    }
    // A shallow parapet reads as an edge from below and is a natural perch.
    const parapet = (px, y, pz, pw, pd, color = accent) => {
      const t = .42, ph = .46
      box(px, y + ph / 2, pz - pd / 2 + t / 2, pw, ph, t, color)
      box(px, y + ph / 2, pz + pd / 2 - t / 2, pw, ph, t, color)
      box(px - pw / 2 + t / 2, y + ph / 2, pz, t, ph, pd - 2 * t, color)
      box(px + pw / 2 - t / 2, y + ph / 2, pz, t, ph, pd - 2 * t, color)
      for (const i of [-1, 1]) for (const j of [-1, 1])
        perch(px + i * (pw / 2 - .24), y + ph, pz + j * (pd / 2 - .24))
    }

    if (forced?.make) { forced.make({part, parapet, b, cx, cz, w, d}); return b }

    if (zone === 'netloft' || (zone === 'loom' && h < 30 && random() < .6)) {
      const top = part(cx, 0, cz, w, h, d)
      if (random() < .62) {
        const alongX = w > d, rise = Math.min(w, d) * .27
        prisms.push({x: cx, y: top, z: cz, w: w + .5, h: rise, d: d + .5, alongX, color: TILE[random.pick(['brick', 'slate', 'teal', 'ink'])]})
        // Two steps stand in for the slope: close enough underfoot.
        const s = alongX ? [w, d * .66] : [w * .66, d], t = alongX ? [w, d * .3] : [w * .3, d]
        boxes.push({x: cx, y: top + rise * .25, z: cz, w: s[0], h: rise * .5, d: s[1], solid: true, hidden: true})
        boxes.push({x: cx, y: top + rise * .44, z: cz, w: t[0], h: rise * .88, d: t[1], solid: true, hidden: true})
        const e = alongX ? [w / 2 - .4, 0] : [0, d / 2 - .4]
        perch(cx - e[0], top + rise, cz - e[1], 'ridge'); perch(cx + e[0], top + rise, cz + e[1], 'ridge')
        b.h = top + rise
      } else {
        parapet(cx, top, cz, w, d)
        rooftop(cx, top, cz, w, d, false)
      }
      if (zone === 'loom' && random() < .4) chimney(cx + (random() - .5) * w * .5, 0, cz + (random() - .5) * d * .5, top + random.range(16, 34))
    } else if (h > 68) {
      // Podium, shaft, setbacks, crown.
      let y = part(cx, 0, cz, w, random.range(11, 19), d, random() < .5 ? 2 : style)
      parapet(cx, y, cz, w, d)
      let pw = w * random.range(.66, .8), pd = d * random.range(.66, .8)
      const steps = h > 120 ? 3 : random.int(1, 2)
      let left = h - y
      for (let i = 0; i < steps; i++) {
        const share = i === steps - 1 ? left : left * random.range(.45, .62)
        y = part(cx, y, cz, pw, share, pd, style, {shop: 0}); left = h - y
        parapet(cx, y, cz, pw, pd)
        if (left < 8) break
        if (i < steps - 1) { pw *= random.range(.7, .82); pd *= random.range(.7, .82) }
      }
      const top = b.tops.at(-1)
      if (random() < .7) mast(cx, top.y, cz, random.range(12, 30))
      else rooftop(cx, top.y, cz, top.w, top.d, true)
    } else {
      let y = part(cx, 0, cz, w, h, d)
      parapet(cx, y, cz, w, d)
      if (random() < .4 && thin > 14 && h > 26) {
        const pw = w * random.range(.5, .72), pd = d * random.range(.5, .72)
        y = part(cx, y, cz, pw, random.range(7, 16), pd, style, {shop: 0})
        parapet(cx, y, cz, pw, pd)
        rooftop(cx, y, cz, pw, pd, true)
      } else rooftop(cx, y, cz, w, d, true)
    }
    if (shop && random() < .75) {
      const color = TILE[random.pick(['coral', 'butter', 'jade', 'cobalt', 'cream'])]
      for (const [ax, az, len, yaw] of [[cx, z + d + .8, w, 0], [cx, z - .8, w, Math.PI], [x + w + .8, cz, d, Math.PI / 2], [x - .8, cz, d, -Math.PI / 2]])
        if (random() < .62) awnings.push({x: ax, y: 3.35, z: az, len: len * random.range(.42, .86), yaw, color})
    }
    if (zone === 'lantern' && h > 20 && random() < .8) {
      const s = random() < .5 ? -1 : 1
      signs.push({x: cx + s * (w / 2 + .85), y: random.range(9, Math.min(h - 4, 22)), z: cz + (random() - .5) * d * .6,
        h: random.range(5, 9), color: TILE[random.pick(['coral', 'butter', 'jade', 'cobalt', 'rose'])], seed: random()})
    }
    return b
  }

  function mast(x, y, z, h) {
    cylinders.push({x, y: y + h / 2, z, r: .22, top: .09, h, color: TILE.cream, layer: 'far'})
    boxes.push({x, y: y + h / 2, z, w: .4, h, d: .4, solid: true, hidden: true})
    box(x, y + 1.1, z, 3.2, 2.2, 3.2, TILE.slate)
    perch(x, y + h, z, 'mast')
  }
  function chimney(x, y, z, h) {
    cylinders.push({x, y: y + h / 2, z, r: 2.1, top: 1.45, h, color: TILE.brick, layer: 'far', band: TILE.cream})
    boxes.push({x, y: y + h / 2, z, w: 3, h, d: 3, solid: true, hidden: true})
    perch(x + 1.1, y + h, z, 'chimney')
  }
  function rooftop(x, y, z, w, d, stair) {
    const n = Math.min(w, d)
    if (n < 9) return
    const at = m => (random() - .5) * m
    if (stair) {
      const sw = random.range(3, 4.6), sx = x + at(w - sw - 3), sz = z + at(d - 7)
      box(sx, y + 1.35, sz, sw, 2.7, 3.4, TILE.chalk)
      box(sx, y + 2.78, sz, sw + .5, .16, 3.9, TILE.slate)
      box(sx, y + 1.0, sz + 1.72, 1.1, 2, .08, TILE.teal, {solid: false, layer: 'near'})
    }
    if (n > 12 && random() < .55) {
      const r = random.range(1.3, 1.9), h = random.range(2.8, 3.8), tx = x + at(w - 7), tz = z + at(d - 7)
      tanks.push({x: tx, y, z: tz, r, h, color: TILE[random.pick(['ochre', 'brick', 'cream', 'mint'])]})
      boxes.push({x: tx, y: y + (h + 2.6) / 2, z: tz, w: r * 1.8, h: h + 2.6, d: r * 1.8, solid: true, hidden: true})
      perch(tx, y + h + 3.1, tz, 'tank')
    }
    const count = random.int(1, 4)
    for (let i = 0; i < count; i++) {
      const bw = random.range(1.2, 2.6), bh = random.range(.8, 1.7), bd = random.range(1.2, 3)
      box(x + at(w - 5), y + bh / 2, z + at(d - 5), bw, bh, bd, random() < .5 ? TILE.slate : TILE.chalk, {layer: 'near'})
    }
    if (n > 14 && random() < .3) {
      // A glasshouse or a bed of planting softens the higher roofs.
      const gx = x + at(w - 9), gz = z + at(d - 9)
      for (let i = 0; i < 3; i++) trees.push({x: gx + at(4), y, z: gz + at(4), s: random.range(.45, .7), tone: random()})
      box(gx, y + .25, gz, 5.4, .5, 5.4, TILE.ochre, {layer: 'near'})
    }
  }

  // ---------------------------------------------------------------- blocks
  const blocks = []
  for (const side of [-1, 1]) for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) {
    const x = side > 0 ? X0 + c * PITCH : -(X0 + c * PITCH + BLOCK)
    const z = 344 - r * PITCH
    const park = parkCell(side, c, r), plaza = plazaCell(side, c, r)
    blocks.push({x, z, side, c, r, park, plaza})
    if (park || plaza) continue
    const m = 3.6, bx = x + m, bz = z + m, s = BLOCK - 2 * m
    const roll = random(), zone = districtAt(x + 26, z + 26)
    if (zone === 'exchange' ? roll < .5 : roll < .12) building(bx, bz, s, s, side)
    else if (roll < .55) {
      const k = random.range(.42, .58) * s, gap = random() < .5 ? 0 : 4.2
      if (random() < .5) { building(bx, bz, k - gap / 2, s, side); building(bx + k + gap / 2, bz, s - k - gap / 2, s, side) }
      else { building(bx, bz, s, k - gap / 2, side); building(bx, bz + k + gap / 2, s, s - k - gap / 2, side) }
    } else {
      const kx = random.range(.42, .58) * s, kz = random.range(.42, .58) * s, g = random() < .4 ? 2.1 : 0
      building(bx, bz, kx - g, kz - g, side); building(bx + kx + g, bz, s - kx - g, kz - g, side)
      building(bx, bz + kz + g, kx - g, s - kz - g, side); building(bx + kx + g, bz + kz + g, s - kx - g, s - kz - g, side)
    }
  }

  // ------------------------------------------------------------- landmarks
  // The Exchange. Six tiers and a flagstaff, visible from everywhere.
  {
    const p = blocks.find(b => b.plaza), cx = p.x + 26, cz = p.z + 26
    building(p.x + 5, p.z + 5, 42, 42, 1, {h: 240, style: 0, tint: TILE.cream, make({part, parapet, b}) {
      let y = 0, w = 42
      for (const [h, k, st] of [[21, .8, 2], [56, .8, 0], [49, .78, 0], [35, .74, 0], [21, .7, 4], [14, .5, 5]]) {
        y = part(cx, y, cz, w, h, w, st, {shop: y ? 0 : 1, landmark: 1})
        parapet(cx, y, cz, w, w, TILE.coral)
        w *= k
      }
      mast(cx, y, cz, 34)
      b.name = 'The Exchange'
    }})
  }
  // The Loom Towers and the bridge that joins them.
  {
    const a = blocks.find(b => b.side < 0 && b.c === 4 && b.r === 9), bb = blocks.find(b => b.side < 0 && b.c === 4 && b.r === 10)
    for (const q of [a, bb]) {
      const near = o => o.x > q.x && o.x < q.x + BLOCK && o.z > q.z && o.z < q.z + BLOCK
      strip(near)
      building(q.x + 9, q.z + 9, 34, 34, -1, {h: 120, style: 1, tint: TILE.jade, make({part, parapet, b}) {
        let y = part(q.x + 26, 0, q.z + 26, 34, 15, 34, 2)
        parapet(q.x + 26, y, q.z + 26, 34, 34)
        y = part(q.x + 26, y, q.z + 26, 24, 95, 24, 1, {shop: 0, landmark: 1})
        parapet(q.x + 26, y, q.z + 26, 24, 24, TILE.butter)
        mast(q.x + 26, y, q.z + 26, 16)
        b.name = 'Loom Tower'
      }})
    }
    const x = a.x + 26, z0 = bb.z + 38, z1 = a.z + 14
    parts.push({x, y: 76, z: (z0 + z1) / 2, w: 6, h: 7.6, d: z1 - z0, style: 4, tint: TILE.coral, accent: TILE.cream, floor: 3.8, seed: .4, shop: 0, building: -1})
    perch(x - 2.4, 79.8, (z0 + z1) / 2, 'bridge'); perch(x + 2.4, 79.8, (z0 + z1) / 2, 'bridge')
  }
  // Strip earlier lots so a landmark can stand on a clean block.
  function strip(hit) {
    for (const list of [parts, boxes, cylinders, prisms, perches, awnings, tanks, signs, trees, buildings])
      for (let i = list.length - 1; i >= 0; i--) if (hit(list[i])) list.splice(i, 1)
  }

  // Signal House: a lantern tower on the harbour mole.
  const mole = {x: -318, z: 560}
  boxes.push({x: mole.x, y: -3, z: 492, w: 15, h: 8, d: 150, color: 0xb9b0a0, solid: true, layer: 'far'})
  boxes.push({x: mole.x, y: -2.5, z: mole.z + 14, w: 34, h: 9, d: 34, color: 0xb9b0a0, solid: true, layer: 'far'})
  cylinders.push({x: mole.x, y: 2 + 26, z: mole.z + 14, r: 6.4, top: 4, h: 52, color: TILE.cream, layer: 'far', band: TILE.coral})
  boxes.push({x: mole.x, y: 28, z: mole.z + 14, w: 9, h: 52, d: 9, solid: true, hidden: true})
  cylinders.push({x: mole.x, y: 54.5, z: mole.z + 14, r: 6.6, top: 6.6, h: 1, color: TILE.ink, layer: 'far'})
  boxes.push({x: mole.x, y: 54.5, z: mole.z + 14, w: 11.6, h: 1, d: 11.6, solid: true, hidden: true})
  cylinders.push({x: mole.x, y: 58, z: mole.z + 14, r: 2.9, top: 2.9, h: 6, color: 0xffd98a, layer: 'far', glow: 1})
  cylinders.push({x: mole.x, y: 62.6, z: mole.z + 14, r: 3.9, top: .3, h: 3.2, color: TILE.coral, layer: 'far'})
  boxes.push({x: mole.x, y: 59, z: mole.z + 14, w: 5, h: 9, d: 5, solid: true, hidden: true})
  perch(mole.x, 64.3, mole.z + 14, 'lantern'); perch(mole.x + 5.2, 55, mole.z + 14, 'lantern')

  // -------------------------------------------------------------- harbour
  for (const [i, x] of [58, 148, 238, 328, 418].entries()) crane(x, 409, i)
  function crane(x, z, i) {
    const c = i % 2 ? TILE.butter : TILE.coral, top = 44, dark = TILE.ink
    for (const sx of [-8, 8]) for (const sz of [-7, 7]) box(x + sx, top / 2, z + sz, 1.5, top, 1.5, c)
    for (const sx of [-8, 8]) { box(x + sx, 14, z, 1, 1.2, 14, c); box(x + sx, top - 1, z, 1.3, 1.6, 15, c) }
    for (const sz of [-7, 7]) box(x, 14, z + sz, 16, 1.2, 1, c)
    // The boom reaches 62 m over the water. Best launch in town.
    box(x, top + 1, z + 20, 3.4, 2, 92, c)
    box(x, top + 12, z - 4, 1.4, 22, 1.4, c)
    box(x, top + 23, z - 4, 3, 1, 3, dark)
    box(x, top + 3.4, z - 22, 6, 3.8, 9, TILE.cream)
    box(x, top - 2.2, z + 30, 3, 2.4, 3.6, dark, {layer: 'near'})
    cables.push({a: [x, top + 23, z - 4], b: [x, top + 2, z + 62], sag: 0, r: .09, color: dark})
    cables.push({a: [x, top + 23, z - 4], b: [x, top + 2, z + 34], sag: 0, r: .09, color: dark})
    cables.push({a: [x, top + 23, z - 4], b: [x, top + 5, z - 24], sag: 0, r: .09, color: dark})
    cables.push({a: [x, top - 3, z + 30], b: [x, 14, z + 30], sag: 0, r: .07, color: dark})
    perch(x, top + 2, z + 65.6, 'boom'); perch(x, top + 23.5, z - 4, 'crane'); perch(x, top + 2, z + 34, 'boom')
  }
  // Two container ships and their stacks.
  for (const [sx, sz, len, hue] of [[196, 466, 150, TILE.teal], [372, 470, 118, TILE.plum]]) {
    ships.push({x: sx, z: sz, len, w: 22, color: hue})
    box(sx, .2, sz, len, 9.6, 21, hue)
    box(sx + len / 2 + 5, 1.6, sz, 10, 7, 12, hue)
    box(sx - len / 2 + 9, 13, sz, 11, 16, 19, TILE.cream)
    box(sx - len / 2 + 9, 22.4, sz, 13, 3, 23, TILE.chalk)
    box(sx - len / 2 + 5, 27, sz, 4, 7, 5, TILE.coral)
    perch(sx - len / 2 + 5, 30.5, sz, 'ship')
    for (let i = 0; i < Math.floor((len - 34) / 13); i++) for (let j = 0; j < 7; j++) {
      const high = random.int(0, 4)
      for (let k = 0; k < high; k++) box(sx - len / 2 + 28 + i * 13, 6.4 + k * 2.7, sz - 8.1 + j * 2.7, 12.2, 2.6, 2.56,
        TILE[random.pick(['coral', 'butter', 'teal', 'cream', 'jade', 'cobalt', 'brick', 'ochre'])], {layer: 'far', container: 1})
    }
  }
  // The Perpetua. Four masts, twelve yards: a climbing frame at anchor.
  {
    const x = -150, z = 494, len = 104
    box(x, -.6, z, len, 7.4, 13, TILE.ink)
    box(x, 3.25, z, len + .6, .5, 13.6, TILE.butter)
    box(x, 3.6, z, len - 3, .4, 12, 0xb98a55)
    box(x - len / 2 + 9, 5.6, z, 17, 3.8, 12.6, TILE.ink)
    box(x + len / 2 + 8, 5, z, 18, 1, 1, 0xb98a55)
    for (const [i, mx] of [-38, -13, 13, 38].entries()) {
      const h = [40, 52, 54, 44][i]
      cylinders.push({x: x + mx, y: 3 + h / 2, z, r: .62, top: .24, h, color: 0xb98a55, layer: 'far'})
      boxes.push({x: x + mx, y: 3 + h / 2, z, w: .9, h, d: .9, solid: true, hidden: true})
      perch(x + mx, 3 + h, z, 'mast')
      for (const [k, w] of [[.36, 27], [.6, 21], [.82, 14]]) {
        box(x + mx + .7, 3 + h * k, z, .5, .5, w, 0x9c7040)
        perch(x + mx + .7, 3 + h * k + .25, z + w * .46, 'yard'); perch(x + mx + .7, 3 + h * k + .25, z - w * .46, 'yard')
        sails.push({x: x + mx + 1.1, y: 3 + h * k - .5, z, w: w * .9, h: h * .17})
      }
      for (const s of [-1, 1]) cables.push({a: [x + mx, 3 + h * .82, z], b: [x + mx - 4, 3.6, z + s * 6.2], sag: 0, r: .045, color: TILE.ink})
      if (i < 3) cables.push({a: [x + mx, 3 + h, z], b: [x + [-13, 13, 38][i], 3 + [52, 54, 44][i], z], sag: 2.4, r: .05, color: TILE.ink, flags: 1})
    }
  }
  // The Strand: a suspension bridge across the harbour mouth.
  {
    const z = 640, half = 300, tower = 150, top = 104, deck = 21
    box(0, deck - 1, z, half * 2 + 60, 2, 15, TILE.slate)
    for (const s of [-1, 1]) {
      box(0, deck + .55, z + s * 7.2, half * 2 + 60, 1.1, .4, TILE.jade)
      for (const t of [-1, 1]) {
        box(t * tower, top / 2 - 4, z + s * 9, 4.4, top + 8, 4.4, TILE.jade)
        perch(t * tower, top + .2, z + s * 9, 'tower')
      }
      const at = x => {
        const a = Math.abs(x)
        return a < tower ? deck + 7 + (top - deck - 8) * (a / tower) ** 2 : top - (top - deck - 1) * ((a - tower) / (half - tower)) ** .82
      }
      for (let x = -half; x < half; x += 12) {
        const y0 = at(x), y1 = at(x + 12)
        cables.push({a: [x, y0, z + s * 9], b: [x + 12, y1, z + s * 9], sag: 0, r: .34, color: TILE.jade})
        // The main cable carries a line. Stepped boxes follow its curve.
        boxes.push({x: x + 6, y: (y0 + y1) / 2, z: z + s * 9, w: 12, h: Math.abs(y1 - y0) + .6, d: .7, solid: true, hidden: true})
        if (x % 24 === 0) cables.push({a: [x, y0, z + s * 9], b: [x, deck, z + s * 7.4], sag: 0, r: .08, color: TILE.jade})
      }
    }
    for (const t of [-1, 1]) for (const y of [deck + 22, top - 12, top - 3]) box(t * tower, y, z, 3, 3, 14, TILE.jade)
    for (const t of [-1, 1]) box(t * tower, -6, z, 15, 12, 30, 0xb9b0a0)
  }

  // --------------------------------------------------------------- canal
  for (let r = 0; r <= ROWS; r++) {
    const z = 406 - r * PITCH
    if (r === 0) continue
    // Humped footbridges alternate with flat road bridges.
    const road = r % 3 !== 0
    box(0, road ? .1 : 1.4, z, CANAL * 2 + 2, road ? 1 : .8, road ? 15 : 5, road ? TILE.slate : TILE.coral)
    for (const s of [-1, 1]) box(0, road ? 1.1 : 2.3, z + s * (road ? 7.3 : 2.4), CANAL * 2 + 2, 1, .3, TILE.cream)
    if (!road) for (const s of [-1, 1]) box(s * (CANAL + 2.6), .6, z, 3.4, 1.2, 5, TILE.cream)
  }
  for (const s of [-1, 1]) for (let z = -540; z < 410; z += 24) {
    if (z > -530) trees.push({x: s * (CANAL + 3.2), y: 0, z: z + 7, s: random.range(.85, 1.2), tone: random()})
    lamps.push({x: s * (CANAL + 1.4), z: z + 17, yaw: s > 0 ? Math.PI / 2 : -Math.PI / 2})
  }

  // ---------------------------------------------------------------- park
  const pk = {x0: -(X0 + 3 * PITCH + BLOCK), x1: -(X0 + 2 * PITCH), z0: 344 - 6 * PITCH, z1: 344 - 4 * PITCH + BLOCK}
  for (let i = 0; i < 150; i++) {
    const x = random.range(pk.x0 + 4, pk.x1 - 4), z = random.range(pk.z0 + 4, pk.z1 - 4)
    const cx = (pk.x0 + pk.x1) / 2, cz = (pk.z0 + pk.z1) / 2
    if (Math.hypot((x - cx) / 1.1, z - cz) < 34 || Math.abs(x - cx) < 4 || Math.abs(z - cz) < 4) continue
    trees.push({x, y: 0, z, s: random.range(1.1, 1.9), tone: random()})
  }
  {
    const cx = (pk.x0 + pk.x1) / 2, cz = (pk.z0 + pk.z1) / 2
    cylinders.push({x: cx, y: .35, z: cz, r: 17, top: 17, h: .7, color: TILE.cream, layer: 'far'})
    cylinders.push({x: cx, y: .75, z: cz, r: 16, top: 16, h: .1, color: 0x2f8f93, layer: 'far'})
    boxes.push({x: cx, y: .35, z: cz, w: 26, h: .7, d: 26, solid: true, hidden: true})
    // The Splice: a knot of tile standing in the fountain.
    box(cx, 11, cz, 3.2, 22, 3.2, TILE.coral); box(cx, 24, cz, 11, 3.2, 3.2, TILE.butter)
    box(cx + 4.4, 18.4, cz, 2.6, 8, 2.6, TILE.cobalt); box(cx - 4.4, 29, cz, 2.6, 7, 2.6, TILE.jade)
    perch(cx - 4.4, 32.5, cz, 'statue')
  }

  // ------------------------------------------------------------- streets
  for (const b of blocks) {
    if (b.park) continue
    for (const [x, z, yaw] of [[b.x + 14, b.z - 1.2, 0], [b.x + 38, b.z + BLOCK + 1.2, Math.PI], [b.x - 1.2, b.z + 34, Math.PI / 2], [b.x + BLOCK + 1.2, b.z + 14, -Math.PI / 2]])
      if (random() < .8) lamps.push({x, z, yaw})
    if (random() < .7) for (const z of [b.z + 9, b.z + 24, b.z + 41]) if (random() < .6)
      trees.push({x: b.side > 0 ? b.x + 1.5 : b.x + BLOCK - 1.5, y: 0, z, s: random.range(.7, 1), tone: random()})
  }
  // Bunting between facing cornices in Lantern Row.
  for (const b of blocks) {
    if (districtAt(b.x + 26, b.z + 26) !== 'lantern' || b.park || random() < .35) continue
    const z = b.z + random.range(10, 42), y = random.range(9, 13)
    bunting.push({a: [b.x + BLOCK - 3.2, y, z], b: [b.x + BLOCK + 23.2, y + random.range(-1, 1), z + random.range(-5, 5)], sag: 2.2})
  }

  // -------------------------------------------------------------- tramway
  // A loop of cable cars over the rooftops, harbour to mill and back.
  const tram = [[-100, 62, 402], [-100, 66, 220], [-100, 74, 40], [-100, 82, -140], [-100, 78, -320], [-100, 70, -500],
    [-172, 70, -536], [-388, 66, -536], [-460, 62, -500], [-460, 60, -320], [-460, 56, -140], [-460, 52, 40], [-460, 52, 220], [-460, 54, 402], [-388, 56, 412], [-172, 60, 412]]
  for (const [x, y, z] of tram) {
    box(x, y / 2, z, 2.2, y, 2.2, TILE.cream)
    box(x, y + .4, z, 7.4, .9, 1.4, TILE.coral)
    box(x, 1.4, z, 4.4, 2.8, 4.4, TILE.slate)
    perch(x, y + .85, z, 'pylon')
  }

  return {parts, boxes, cylinders, prisms, perches, lamps, trees, awnings, tanks, signs, buildings, blocks,
    bunting, cables, ships, sails, tram, park: pk, mole, seed}
}

// Everything solid, from the plan alone.
export function solidify(plan, solids) {
  // Two slabs of land either side of the canal, with vertical quay walls.
  solids.add(LAND.minX, -14, LAND.north, -CANAL, 0, SHORE, {kind: 'ground'})
  solids.add(CANAL, -14, LAND.north, LAND.maxX, 0, SHORE, {kind: 'ground'})
  solids.add(-CANAL, -14, LAND.north, CANAL, 0, -552, {kind: 'ground'})
  for (const p of plan.parts) solids.add(p.x - p.w / 2, p.y - p.h / 2, p.z - p.d / 2, p.x + p.w / 2, p.y + p.h / 2, p.z + p.d / 2,
    {kind: 'building', building: p.building})
  for (const b of plan.boxes) if (b.solid) solids.add(b.x - b.w / 2, b.y - b.h / 2, b.z - b.d / 2, b.x + b.w / 2, b.y + b.h / 2, b.z + b.d / 2, {kind: 'prop'})
  for (const l of plan.lamps) solids.add(l.x - .12, 0, l.z - .12, l.x + .12, 6.4, l.z + .12, {kind: 'lamp', thin: true})
  // Drop perches where a body would not fit, such as inside the next setback.
  plan.perches = plan.perches.filter(p => {
    let free = true
    solids.each(p.x - .4, p.z - .4, p.x + .4, p.z + .4, s => {
      if (s.max.y > p.y + .1 && s.min.y < p.y + 1.7 && s.min.x < p.x + .36 && s.max.x > p.x - .36 && s.min.z < p.z + .36 && s.max.z > p.z - .36) free = false
    })
    return free
  })
  return solids
}
