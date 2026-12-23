import {clamp, damp} from './util.js'

// Keyboard, mouse, gamepad and touch, reduced to one small record per frame.
// Pointer lock can be refused (embedded pages, some browsers). Then the
// pointer steers instead: the further it sits from the middle, the faster the
// view turns, and every button still works.
const MAP = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  ShiftLeft: 'run', ShiftRight: 'run', Space: 'jump', KeyE: 'hook', KeyQ: 'pull', KeyC: 'dive', KeyX: 'dive', KeyF: 'trick'
}
const ONCE = {KeyR: 'reset', KeyN: 'hour', KeyO: 'weather', KeyM: 'mute', KeyV: 'hud', KeyH: 'help', KeyP: 'pause', Escape: 'pause'}

export function makeInput(canvas, handlers) {
  const down = new Set(), pressed = new Set()
  let lookX = 0, lookY = 0, locked = false, refused = false, active = false, pointerX = 0, pointerY = 0, steerX = 0, steerY = 0, device = 'mouse', sensitivity = 1, invert = false
  const touch = {x: 0, y: 0}
  const hold = (name, on, from = 'mouse') => {
    if (on) { if (!down.has(name)) pressed.add(name); down.add(name); if (device !== from) { device = from; handlers.device?.(from) } } else down.delete(name)
  }
  addEventListener('keydown', e => {
    if (e.target.closest?.('input,select,textarea')) return
    if (ONCE[e.code]) { if (!e.repeat) handlers.command?.(ONCE[e.code], e); return }
    const name = MAP[e.code]
    if (!name || !active) return
    e.preventDefault(); if (!e.repeat) hold(name, true)
  })
  addEventListener('keyup', e => { const name = MAP[e.code]; if (name) { hold(name, false); if (active) e.preventDefault() } })
  canvas.addEventListener('mousedown', e => {
    if (!active) return
    e.preventDefault(); lock()
    if (e.button === 0) hold('line', true); if (e.button === 2) hold('hook', true); if (e.button === 1) hold('pull', true)
  })
  addEventListener('mouseup', e => { if (e.button === 0) hold('line', false); if (e.button === 2) hold('hook', false); if (e.button === 1) hold('pull', false) })
  canvas.addEventListener('contextmenu', e => e.preventDefault())
  addEventListener('mousemove', e => {
    pointerX = e.clientX / innerWidth * 2 - 1; pointerY = e.clientY / innerHeight * 2 - 1
    // Some drivers report one huge jump when the lock begins.
    if (locked && Math.abs(e.movementX) < 400 && Math.abs(e.movementY) < 400) { lookX += e.movementX * .0021 * sensitivity; lookY += e.movementY * .0021 * sensitivity }
  })
  document.addEventListener('pointerlockchange', () => {
    const was = locked; locked = document.pointerLockElement === canvas
    if (was && !locked && active) handlers.unlocked?.()
  })
  document.addEventListener('pointerlockerror', () => { refused = true })
  function lock() {
    if (locked || refused || !active || matchMedia('(pointer:coarse)').matches) return
    try { const r = canvas.requestPointerLock?.(); r?.catch?.(() => { refused = true }); if (!canvas.requestPointerLock) refused = true } catch { refused = true }
  }
  addEventListener('blur', () => { down.clear(); touch.x = touch.y = 0 })

  const pad = {last: [], x: 0, y: 0, lx: 0, ly: 0}
  const BUTTONS = {0: 'jump', 1: 'dive', 2: 'hook', 3: 'trick', 5: 'pull', 6: 'hook', 7: 'line'}
  function readPad() {
    const g = [...(navigator.getGamepads?.() || [])].find(Boolean)
    pad.x = pad.y = pad.lx = pad.ly = 0
    if (!g) return
    const dead = v => Math.abs(v) < .16 ? 0 : (v - Math.sign(v) * .16) / .84
    pad.x = dead(g.axes[0] || 0); pad.y = dead(g.axes[1] || 0); pad.lx = dead(g.axes[2] || 0); pad.ly = dead(g.axes[3] || 0)
    if (pad.x || pad.y || pad.lx || pad.ly) { if (device !== 'pad') { device = 'pad'; handlers.device?.('pad') } }
    g.buttons.forEach((b, i) => {
      if (b.pressed === !!pad.last[i]) return
      pad.last[i] = b.pressed
      if (i === 9 && b.pressed) return handlers.command?.('pause')
      if (!active) { if (b.pressed) handlers.menuPad?.(i); return }
      if (BUTTONS[i]) hold(BUTTONS[i], b.pressed, 'pad')
    })
  }

  const out = {x: 0, z: 0, jump: false, jumpEdge: false, swing: false, swingEdge: false, dive: false, sprint: false, sprintHeld: false, hookEdge: false, hook: false, pullEdge: false, trickEdge: false, trick: false, lookX: 0, lookY: 0}
  function read(dt) {
    readPad()
    const x = (down.has('right') ? 1 : 0) - (down.has('left') ? 1 : 0) + pad.x + touch.x, z = (down.has('up') ? 1 : 0) - (down.has('down') ? 1 : 0) - pad.y - touch.y
    const l = Math.max(1, Math.hypot(x, z))
    out.x = x / l; out.z = z / l
    const far = Math.hypot(touch.x, touch.y) > .92 || (device === 'pad' && Math.hypot(pad.x, pad.y) > .9)
    out.sprintHeld = down.has('run'); out.sprint = out.sprintHeld || far
    out.swing = down.has('line') || down.has('run'); out.swingEdge = pressed.has('line') || pressed.has('run')
    out.jump = down.has('jump'); out.jumpEdge = pressed.has('jump'); out.dive = down.has('dive')
    out.hook = down.has('hook'); out.hookEdge = pressed.has('hook'); out.pullEdge = pressed.has('pull'); out.trick = down.has('trick'); out.trickEdge = pressed.has('trick')
    let sx = 0, sy = 0
    if (active && !locked && refused && device === 'mouse') { const dead = v => Math.sign(v) * Math.max(0, Math.abs(v) - .14) / .86; sx = dead(pointerX); sy = dead(pointerY) }
    steerX = damp(steerX, sx * Math.abs(sx) * 3.2, 10, dt); steerY = damp(steerY, sy * Math.abs(sy) * 1.7, 10, dt)
    const curve = v => v * Math.abs(v)
    out.lookX = lookX + (steerX + curve(pad.lx) * 3.4) * dt * sensitivity
    out.lookY = (lookY + (steerY + curve(pad.ly) * 2.2) * dt * sensitivity) * (invert ? -1 : 1)
    lookX = lookY = 0; pressed.clear()
    return out
  }
  return {
    read, hold, touch, lock, look(x, y) { lookX += x * sensitivity; lookY += y * sensitivity },
    get locked() { return locked }, get refused() { return refused }, get device() { return device }, set device(v) { device = v },
    set active(v) { active = v; if (!v) { down.clear(); pressed.clear(); if (locked) document.exitPointerLock() } }, get active() { return active },
    set sensitivity(v) { sensitivity = v }, set invert(v) { invert = v }
  }
}
