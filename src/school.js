// "Learn the ropes": eight short lessons. Each waits for you to do the thing.
const L = (id, title, keys, pad, touch, test) => ({id, title, keys, pad, touch, test})
export const LESSONS = [
  L('line', 'Hold a line', 'Jump, then hold {Shift} or {left mouse}', 'Hold {RT}', 'Hold {Swing}', (s, e) => { if (e.type === 'throw') s.n++; return [s.n, 2] }),
  L('clean', 'Let go on the way up', 'Release while you are rising ahead of the anchor. A clean release adds speed', 'Release {RT} as you rise', 'Release {Swing} as you rise', (s, e) => { if (e.type === 'release' && e.clean) s.n++; return [s.n, 3] }),
  L('dive', 'Dive for speed', 'Hold {C} while falling, then throw a line near the bottom', 'Hold {B}, then {RT}', 'Hold {Dive}, then {Swing}', (s, e) => { if (e.type === 'dive') s.a = 1; if (e.type === 'throw' && s.a) { s.n++; s.a = 0 } return [s.n, 1] }),
  L('hook', 'Go where you point', 'Aim at a white diamond and press {E} or {right mouse}', 'Press {X}', 'Tap {Hook}', (s, e) => { if (e.type === 'perch') s.n++; return [s.n, 2] }),
  L('launch', 'Leave faster than you came', 'Press {Space} just as you reach a perch', 'Press {A} on arrival', 'Tap {Jump} on arrival', (s, e) => { if (e.type === 'launch') s.n++; return [s.n, 1] }),
  L('pull', 'Two lines at once', 'Press {Q} in the air for a burst of speed', 'Press {RB}', 'Tap {Pull}', (s, e) => { if (e.type === 'pull') s.n++; return [s.n, 2] }),
  L('trick', 'Fly some flags', 'Press {F} with a direction in the air. Finish before you land', 'Press {Y} with a direction', 'Tap {Trick}', (s, e) => { if (e.type === 'trick') s.n++; return [s.n, 3] }),
  L('wall', 'Run up a wall', 'Hold {W} into a building. {Space} kicks off it', 'Push the stick into a wall', 'Push the stick into a wall', (s, e) => { if (e.type === 'mantle' || e.type === 'walljump') s.n++; return [s.n, 1] })
]
export function makeSchool(ctx) {
  let at = -1, state = null, wait = 0
  const begin = i => { at = i; state = {n: 0}; wait = 0; ctx.lesson(LESSONS[i], 0, 1, i) }
  return {
    start() { begin(0) }, stop() { at = -1; ctx.lesson(null) }, get active() { return at >= 0 },
    event(e) {
      if (at < 0 || wait > 0) return
      const [n, of] = LESSONS[at].test(state, e)
      ctx.lesson(LESSONS[at], Math.min(n, of), of, at)
      if (n >= of) { wait = 1.3; ctx.sound.play.medal(false) }
    },
    step(dt) { if (wait > 0) { wait -= dt; if (wait <= 0) { if (at + 1 < LESSONS.length) begin(at + 1); else { at = -1; ctx.lesson(null); ctx.save.data.learned = true; ctx.save.write(); ctx.schoolDone() } } } }
  }
}
