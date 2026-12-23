import {C, drawFlag, rope} from './flags.js'
import {clamp, damp, sat, wrap, smoothstep} from './util.js'

// Drawn on one 2D canvas over the scene. Down the left runs a halyard: it
// slackens when you fall, snaps tight when your own line does, and carries a
// flag for every move. Across the top a second rope turns with your heading.
const DISPLAY = '"Dela Gothic One",Impact,sans-serif', TEXT = '"Familjen Grotesk",system-ui,sans-serif'

export function makeHud(canvas) {
  const g = canvas.getContext('2d')
  let W = 0, H = 0, ratio = 1, sway = 0, swayRate = 0, slack = 0, slackRate = 0, shown = 0, count = 0, clock = 0, fade = 0, title = 1, strain = 0
  const flying = []        // flags on the hoist: {flag,name,points,y,target,age,gone,vy,spin}
  let payout = null
  function resize() { ratio = Math.min(2, devicePixelRatio || 1); W = innerWidth; H = innerHeight; canvas.width = W * ratio; canvas.height = H * ratio; canvas.style.width = W + 'px'; canvas.style.height = H + 'px' }
  addEventListener('resize', resize); resize()
  const text = (s, x, y, size, {font = TEXT, weight = 600, color = C.white, align = 'left', edge = true, alpha = 1} = {}) => {
    g.save(); g.globalAlpha *= alpha; g.font = `${weight} ${size}px ${font}`; g.textAlign = align; g.textBaseline = 'middle'
    if (edge) { g.strokeStyle = 'rgba(12,16,32,.72)'; g.lineWidth = Math.max(3, size * .2); g.lineJoin = 'round'; g.strokeText(s, x, y) }
    g.fillStyle = color; g.fillText(s, x, y); g.restore()
  }
  const scale = () => clamp(Math.min(W / 1280, H / 720), .62, 1.35)

  const api = {
    add(f) { flying.push({...f, y: H + 40, age: 0, gone: 0, seed: Math.random() * 9}) },
    bank(b) { for (const f of flying) if (!f.gone) f.gone = 1; payout = {text: '+' + b.value.toLocaleString('en-US'), age: 0, sub: b.kinds > 1 ? `${b.count} flags × ${b.kinds}` : `${b.count} flag${b.count > 1 ? 's' : ''}`, good: true}; strain = 1 },
    lose(b, why) { for (const f of flying) if (!f.gone) { f.gone = 2; f.vy = -120 - Math.random() * 160; f.spin = Math.random() * 6 - 3; f.vx = Math.random() * 160 - 40 } payout = {text: why, age: 0, sub: `${b.value.toLocaleString('en-US')} lost`, good: false} },
    clear() { flying.length = 0; payout = null; count = 0 },

    // The wordmark: seven flags that spell HALYARD, each over its letter.
    title(dt, time, on) {
      title = damp(title, on ? 1 : 0, on ? 3 : 7, dt)
      if (title < .01) return
      // On a short, wide screen the menu takes the left, so the name moves over.
      const narrow = W < 760, short = !narrow && H < 520, size = narrow ? W * .108 : short ? clamp((W - 320) / 8.6, 40, 90) : clamp(W * .078, 56, 118), gap = size * 1.21, x0 = short ? W - gap * 7 - 6 : W * (narrow ? .055 : .052), y0 = H * (short ? .05 : .085), up = (1 - title) * -H * .5
      const line = x => { const t = x / W; return y0 + up - Math.sin(t * Math.PI) * -H * .035 + Math.sin(time * .9 + t * 5) * 3 }
      const pts = []; for (let i = 0; i <= 40; i++) { const x = -20 + (W + 40) * i / 40; pts.push([x, line(x)]) }
      rope(g, pts, narrow ? 3 : 5)
      ;[...'HALYARD'].forEach((ch, i) => {
        const x = x0 + i * gap, y = line(x), wave = Math.sin(time * 1.6 + i * .7) * size * .012
        g.fillStyle = C.ink; g.fillRect(x - 1.5, y - 3, 3, size * .84)
        drawFlag(g, ch, x, y + 3, size * 1.02, size * .80, .93, time * .62, {seed: i * 1.9})
        g.save(); g.translate(x + size * .5, y + size * 1.42 + wave); g.rotate(Math.sin(time * 1.1 + i) * .012)
        text(ch, 0, 0, size * 1.02, {font: DISPLAY, weight: 400, align: 'center', edge: false}); g.restore()
      })
    },

    draw(dt, time, s) {
      g.setTransform(ratio, 0, 0, ratio, 0, 0); g.clearRect(0, 0, W, H)
      clock += dt; fade = damp(fade, s.playing && !s.hidden ? 1 : 0, 8, dt)
      api.title(dt, time, s.title)
      if (fade < .01) return
      g.globalAlpha = fade
      const k = scale(), touch = s.touch, h = Math.min(dt, .033)
      // ---------------------------------------------------- the halyard
      const wantSlack = s.taut ? 0 : s.airborne ? clamp(.55 - s.vy * .012, .25, 1.15) : .32
      slackRate += (wantSlack - slack) * 130 * h; slackRate *= Math.exp(-h * 9); slack += slackRate * h
      swayRate += (clamp(-s.turn * 26 - s.side * .9, -34, 34) - sway) * 60 * h; swayRate *= Math.exp(-h * 5); sway += swayRate * h
      strain = damp(strain, 0, 5, dt)
      const x0 = 34 * k, base = H - (touch ? H * .46 : 132 * k), top = -10, at = y => { const t = sat((y - top) / (base - top)); return x0 + (sway * slack * .55 + 13 * slack * k) * Math.sin(t * Math.PI) + (s.taut || strain > .1 ? Math.sin(clock * 70 + t * 9) * 1.3 * (s.load + strain) : 0) }
      const pts = []; for (let i = 0; i <= 26; i++) { const y = top + (base - top) * i / 26; pts.push([at(y), y]) }
      rope(g, pts, 4.4 * k)
      // A cleat to make it fast to.
      g.fillStyle = 'rgba(10,14,28,.55)'; g.fillRect(x0 - 17 * k, base - 3 * k, 34 * k, 10 * k); g.fillStyle = C.yellow; g.fillRect(x0 - 15 * k, base - 1 * k, 30 * k, 6 * k); g.fillRect(x0 - 5 * k, base + 2 * k, 10 * k, 11 * k)
      const fh = 34 * k, step = fh + 9 * k, live = flying.filter(f => !f.gone), room = Math.max(2, Math.floor((base - 40 * k) / step) - 1), wind = clamp(.35 + s.speed / 46, .35, 1)
      live.forEach((f, i) => { f.target = 26 * k + (i - Math.max(0, live.length - room)) * step })
      for (let i = flying.length - 1; i >= 0; i--) {
        const f = flying[i]; f.age += dt
        if (f.gone === 1) { f.vy = (f.vy || 0) - 2600 * dt; f.y += f.vy * dt; if (f.y < -80) { flying.splice(i, 1); continue } }
        else if (f.gone === 2) { f.vy += 1100 * dt; f.y += f.vy * dt; f.x = (f.x || 0) + f.vx * dt; if (f.y > H + 90) { flying.splice(i, 1); continue } }
        else f.y = damp(f.y, f.target, 9, dt)
        const x = at(f.y) + (f.x || 0), a = f.gone ? 1 : smoothstep(f.y, -fh, 0)
        g.save(); g.globalAlpha *= a
        if (f.gone === 2) { g.translate(x, f.y); g.rotate(f.spin * f.age * .4); g.translate(-x, -f.y) }
        g.fillStyle = C.ink; g.fillRect(x - 1, f.y - 2, 2.5, fh + 4)
        drawFlag(g, f.flag, x + 1, f.y, fh * 1.22, fh, f.gone === 2 ? .3 : wind, clock, {seed: f.seed})
        if (f.gone !== 1) { const newest = live.at(-1) === f, tx = x + fh * 1.22 + 13 * k; text(f.name, tx, f.y + fh * .36, (newest ? 17 : 14) * k, {alpha: newest ? 1 : .86}); text(String(f.points), tx, f.y + fh * .84, 12.5 * k, {color: C.yellow, alpha: .95}) }
        g.restore()
      }
      // ---------------------------------------------------------- score
      count = Math.abs(s.total - count) < 2 ? s.total : damp(count, s.total, 7, dt)
      const sy = touch ? base + 40 * k : H - 62 * k, sx = 26 * k
      text(Math.round(count).toLocaleString('en-US'), sx, sy, 40 * k, {font: DISPLAY, weight: 400})
      if (s.kinds > 0) {
        g.font = `400 ${40 * k}px ${DISPLAY}`; const w = g.measureText(Math.round(count).toLocaleString('en-US')).width, bx = sx + w + 20 * k, bw = 92 * k, bh = 34 * k
        // Multiplier pennant. Its fly edge burns down as the hoist times out.
        g.fillStyle = 'rgba(12,16,32,.55)'; g.beginPath(); g.moveTo(bx - 2, sy - bh / 2 - 2); g.lineTo(bx + bw + 6, sy); g.lineTo(bx - 2, sy + bh / 2 + 2); g.fill()
        g.fillStyle = C.yellow; g.beginPath(); g.moveTo(bx, sy - bh / 2); g.lineTo(bx + bw * s.left, sy - bh / 2 * (1 - s.left)); g.lineTo(bx + bw * s.left, sy + bh / 2 * (1 - s.left)); g.lineTo(bx, sy + bh / 2); g.fill()
        text('×' + s.kinds, bx + 6 * k, sy + 1, 20 * k, {font: DISPLAY, weight: 400, color: s.left > .28 ? C.ink : C.white, edge: s.left <= .28}); text(s.pending.toLocaleString('en-US'), bx + bw + 12 * k, sy + 1, 15 * k)
      } else if (s.label) text(s.label, sx + 1, sy + 30 * k, 13 * k, {alpha: .9})
      if (payout) {
        payout.age += dt; const t = payout.age, a = smoothstep(t, 0, .1) * (1 - smoothstep(t, 1.5, 2)), y = sy - 52 * k - 14 * k * smoothstep(t, 0, .4)
        if (t > 2) payout = null; else { text(payout.text, sx, y, 27 * k, {font: DISPLAY, weight: 400, color: payout.good ? C.yellow : '#FF6A5E', alpha: a}); text(payout.sub, sx, y - 26 * k, 13.5 * k, {alpha: a}) }
      }
      // --------------------------------------------------- compass rope
      const cw = Math.min(W * (touch ? .42 : .40), 560), cx = W / 2, cy = 20 * k, sag = 15 * k, span = 1.45
      const cat = u => cy + sag * (1 - u * u), place = b => { const d = wrap(b - s.yaw); return Math.abs(d) < span ? d / span : null }
      const cp = []; for (let i = 0; i <= 24; i++) { const u = i / 12 - 1; cp.push([cx + u * cw / 2, cat(u)]) }
      rope(g, cp, 3 * k)
      for (let i = 0; i < 24; i++) { const u = place(-i * Math.PI / 12); if (u === null) continue; const x = cx - u * cw / 2, a = 1 - Math.pow(Math.abs(u), 4); if (i % 6 === 0) text('NESW'[i / 6], x, cat(u) + 17 * k, 17 * k, {font: DISPLAY, weight: 400, align: 'center', alpha: a}); else { g.save(); g.globalAlpha *= a; g.fillStyle = 'rgba(12,16,32,.6)'; g.fillRect(x - 2.5, cat(u) + 1, 5, 9 * k); g.fillStyle = C.white; g.fillRect(x - 1, cat(u) + 2, 2, 7 * k); g.restore() } }
      for (const m of s.marks) {
        let d = wrap(m.bearing - s.yaw) / span; const out = Math.abs(d) > 1; d = clamp(d, -1, 1)
        if (out && !m.keep) continue
        const x = cx - d * cw / 2, y = cat(d) + 3 * k, z = (m.big ? 20 : 13) * k
        g.fillStyle = C.ink; g.fillRect(x - 1, y - 2, 2, z + 4); drawFlag(g, m.flag, x + 1, y, z * 1.15, z, .9, clock, {seed: m.seed || 0, flip: d < 0 && out, alpha: out ? .85 : 1})
        if (m.text) text(m.text, x + z * .6, y + z + 9 * k, 12.5 * k, {align: 'center'})
      }
      // ------------------------------------------------- things to throw at
      if (s.hook) {
        const p = s.hook, r = (p.foe ? 15 : 10) * k, pulse = 1 + .08 * Math.sin(clock * 9)
        g.save(); g.translate(p.x, p.y); g.rotate(Math.PI / 4 + (p.foe ? clock * 1.6 : 0)); g.scale(pulse, pulse)
        g.strokeStyle = 'rgba(12,16,32,.75)'; g.lineWidth = 6 * k; g.strokeRect(-r, -r, r * 2, r * 2); g.strokeStyle = p.foe ? C.red : C.white; g.lineWidth = 3 * k; g.strokeRect(-r, -r, r * 2, r * 2)
        g.fillStyle = p.foe ? C.white : C.yellow; g.fillRect(-r * .28, -r * .28, r * .56, r * .56); g.restore()
        text(`${Math.round(p.distance)} m`, p.x + 20 * k, p.y, 13 * k); if (p.key) text(p.key, p.x + 20 * k, p.y + 16 * k, 12 * k, {color: C.yellow})
      }
      for (const p of s.points) {
        // Off-screen goals sit on an oval around the middle, pennant pointing out.
        let {x, y, behind} = p; const mx = W / 2, my = H / 2, inside = !behind && x > 60 && x < W - 60 && y > 70 && y < H - 70
        if (!inside) { let dx = x - mx, dy = y - my; if (behind) { dx = -dx; dy = Math.abs(dy) } const l = Math.hypot(dx / (W * .40), dy / (H * .36)) || 1; dx /= l; dy /= l; x = mx + dx; y = my + dy; g.save(); g.translate(x, y); g.rotate(Math.atan2(dy, dx)); g.fillStyle = 'rgba(12,16,32,.7)'; g.beginPath(); g.moveTo(24 * k, 0); g.lineTo(-13 * k, -14 * k); g.lineTo(-13 * k, 14 * k); g.fill(); g.fillStyle = p.color || C.yellow; g.beginPath(); g.moveTo(18 * k, 0); g.lineTo(-9 * k, -9 * k); g.lineTo(-9 * k, 9 * k); g.fill(); g.restore() }
        else { g.fillStyle = C.ink; g.fillRect(x - 1.5, y - 40 * k, 3, 40 * k); drawFlag(g, p.flag, x + 1, y - 40 * k, 25 * k, 20 * k, .9, clock) }
        if (p.text) text(p.text, x + (inside ? 14 * k : 0), y + (inside ? 12 : 30) * k, 14 * k, {align: 'center'})
      }
      // --------------------------------------------- speed as a log-line
      if (!touch) {
        const lx = W - 34 * k, ly = H - 40 * k, len = 230 * k, knots = Math.round(s.speed * 1.944), n = 10
        const lp = []; for (let i = 0; i <= 20; i++) { const u = i / 20; lp.push([lx - len * u, ly + Math.sin(u * Math.PI) * 9 * k * slack + Math.sin(clock * 9 + u * 8) * s.speed * .02]) }
        rope(g, lp, 3.2 * k)
        for (let i = 0; i < n; i++) { const p = lp[Math.round((n - i - .5) / n * 20)], on = s.speed > (i + 1) * 5.4; g.fillStyle = 'rgba(12,16,32,.7)'; g.beginPath(); g.arc(p[0], p[1], 6.6 * k, 0, 7); g.fill(); g.fillStyle = on ? (i > 7 ? C.red : i > 5 ? C.yellow : C.white) : '#7E7462'; g.beginPath(); g.arc(p[0], p[1], 4.6 * k, 0, 7); g.fill() }
        text(String(knots), lx - 30 * k, ly - 33 * k, 34 * k, {font: DISPLAY, weight: 400, align: 'right'}); text('kn', lx, ly - 27 * k, 15 * k, {align: 'right'})
        for (let i = 0; i < s.charges; i++) { const x = lx - len + i * 27 * k, on = i < s.pulls; g.save(); g.globalAlpha *= on ? 1 : .38; g.fillStyle = 'rgba(12,16,32,.6)'; g.fillRect(x - 2, ly - 45 * k, 4, 25 * k); drawFlag(g, on ? 'K' : 'J', x, ly - 44 * k, 19 * k, 15 * k, on ? .85 : .1, clock, {seed: i}); g.restore() }
      }
      if (s.health !== undefined) for (let i = 0; i < s.healthMax; i++) { const x = cx + (i - s.healthMax / 2) * 34 * k, on = i < s.health, y = touch ? 74 * k : H - 58 * k; g.save(); g.globalAlpha *= on ? 1 : .5; g.fillStyle = C.ink; g.fillRect(x - 1, y - 2, 2.5, 30 * k); drawFlag(g, on ? 'V' : 'S', x + 1, y, 27 * k, 21 * k, on ? .8 : .02, clock, {seed: i}); g.restore() }
      if (s.boss) { const w = Math.min(520, W * .44), y = 78 * k; text(s.boss.name, cx, y, 17 * k, {font: DISPLAY, weight: 400, align: 'center'}); g.fillStyle = 'rgba(12,16,32,.7)'; g.fillRect(cx - w / 2 - 3, y + 15 * k, w + 6, 13 * k); s.boss.parts.forEach((p, i, a) => { const pw = w / a.length - 4; g.fillStyle = '#5d2430'; g.fillRect(cx - w / 2 + i * (pw + 4), y + 17 * k, pw, 9 * k); g.fillStyle = C.red; g.fillRect(cx - w / 2 + i * (pw + 4), y + 17 * k, pw * p, 9 * k) }) }
      g.globalAlpha = 1
    }
  }
  return api
}
