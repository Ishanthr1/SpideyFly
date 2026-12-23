// Scoring. Everything you do in the air adds a flag to the hoist. Different
// flags raise the multiplier, repeats are worth less, and the hoist pays out
// when you touch down cleanly or stop adding to it. A tangle loses the lot.
export const MOVES = {
  clean: {name: 'Clean release', flag: 'R', points: 100},
  gybe: {name: 'Gybe', flag: 'O', points: 120}, corkscrew: {name: 'Corkscrew', flag: 'Y', points: 170}, capsize: {name: 'Capsize', flag: 'E', points: 150},
  bowsprit: {name: 'Bowsprit', flag: 'D', points: 140}, whirligig: {name: 'Whirligig', flag: 'N', points: 160}, hammock: {name: 'Hammock', flag: 'J', points: 130}, salute: {name: 'Captain’s salute', flag: 'V', points: 110},
  pull: {name: 'Double pull', flag: 'K', points: 50}, launch: {name: 'Catapult', flag: 'Z', points: 120}, walljump: {name: 'Kick-off', flag: 'L', points: 60}, mantle: {name: 'Over the rail', flag: 'P', points: 40},
  skim: {name: 'Keel skim', flag: 'C', points: 90}, shave: {name: 'Close shave', flag: 'F', points: 80}, drop: {name: 'Long drop', flag: 'S', points: 140}, stowaway: {name: 'Stowaway', flag: 'G', points: 100},
  gate: {name: 'Mail hoop', flag: 'X', points: 60}, strike: {name: 'Strike', flag: 'U', points: 110}, wreck: {name: 'Magpie down', flag: 'W', points: 180}, lantern: {name: 'Lantern', flag: 'I', points: 250}
}
export const HOLD = 5.5, TOP = 9

export function makeHoist(on = {}) {
  let flags = [], left = 0, total = 0, best = 0
  const kinds = () => Math.min(TOP, new Set(flags.map(f => f.id)).size)
  const sum = () => flags.reduce((s, f) => s + f.points, 0)
  const api = {
    add(id, scale = 1) {
      const move = MOVES[id]; if (!move) return 0
      const seen = flags.reduce((n, f) => n + (f.id === id), 0)
      const points = Math.max(5, Math.round(move.points * scale * Math.pow(.62, seen) / 5) * 5)
      const f = {id, name: move.name, flag: move.flag, points}
      flags.push(f); left = HOLD; on.add?.(f, kinds()); return points
    },
    tick(dt, waiting) {
      if (!flags.length) return
      // Time only runs once the last flag has had a moment to breathe.
      if (!waiting) left -= dt
      if (left <= 0) api.bank('time')
    },
    bank(reason = 'land') {
      if (!flags.length) return 0
      const value = sum() * kinds(), count = flags.length, kindsNow = kinds()
      total += value; best = Math.max(best, value); flags = []; left = 0
      on.bank?.({value, count, kinds: kindsNow, reason, total}); return value
    },
    lose(reason) { if (!flags.length) return; const value = sum() * kinds(); flags = []; left = 0; on.lose?.({value, reason}) },
    reset() { flags = []; left = total = best = 0 },
    get flags() { return flags }, get kinds() { return kinds() }, get pending() { return sum() * kinds() }, get total() { return total }, get best() { return best }, get left() { return left / HOLD }
  }
  return api
}
