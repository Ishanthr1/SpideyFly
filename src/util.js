import {MathUtils} from 'three'

export const TAU = Math.PI * 2
export const {clamp, lerp, smoothstep} = MathUtils
export const sat = x => x < 0 ? 0 : x > 1 ? 1 : x
export const ease = u => u * u * (3 - 2 * u)

// Exponential approach. The gap left after a step depends only on elapsed
// time, so 60 Hz and 144 Hz displays settle at the same rate.
export const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-dt * k))
export const wrap = a => Math.atan2(Math.sin(a), Math.cos(a))
export const dampAngle = (a, b, k, dt) => a + wrap(b - a) * (1 - Math.exp(-dt * k))

// Rises over a..b, holds, falls over c..d.
export const bell = (t, a, b, c, d) => smoothstep(t, a, b) * (1 - smoothstep(t, c, d))

// mulberry32. The city, the crowd and the tests all need repeatable numbers.
export function rng(seed) {
  let a = seed >>> 0
  const next = () => {
    a = a + 0x6D2B79F5 | 0
    let t = Math.imul(a ^ a >>> 15, 1 | a)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
  next.range = (lo, hi) => lo + (hi - lo) * next()
  next.int = (lo, hi) => Math.floor(lo + (hi - lo + 1) * next())
  next.pick = list => list[Math.floor(next() * list.length)]
  return next
}
