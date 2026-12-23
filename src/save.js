const KEY = 'halyard.v1'
const fresh = () => ({
  settings: {volume: .8, music: .7, effects: .9, sensitivity: 1, invert: false, fov: 64, shake: 1, follow: 1, quality: 'high', resolution: 1, adaptive: true, blur: true, hour: 'golden', storm: 0},
  rig: 'tern', lanterns: [], posts: {}, watch: 0, best: 0, learned: false, stats: {distance: 0, swings: 0, clean: 0, topSpeed: 0, time: 0}
})
// Storage can be missing or full in private windows. The game runs without it.
export function makeSave() {
  let data = fresh()
  try { const old = JSON.parse(localStorage.getItem(KEY) || 'null'); if (old && typeof old === 'object') { const base = fresh(); data = {...base, ...old, settings: {...base.settings, ...old.settings}, stats: {...base.stats, ...old.stats}} } } catch {}
  return {
    get data() { return data },
    write() { try { localStorage.setItem(KEY, JSON.stringify(data)) } catch {} },
    wipe() { const s = data.settings; data = fresh(); data.settings = s; this.write() },
    // One mark a lantern, one to three a medal, one a wave held.
    get marks() { return data.lanterns.length + Object.values(data.posts).reduce((s, p) => s + (p.medal || 0), 0) + (data.watch || 0) }
  }
}
export const QUALITY = {
  low: {shadows: 0, aa: 0, bloom: false, occlusion: false, crowd: .3}, medium: {shadows: 1, aa: 2, bloom: true, occlusion: false, crowd: .6},
  high: {shadows: 2, aa: 4, bloom: true, occlusion: true, crowd: 1}, ultra: {shadows: 3, aa: 4, bloom: true, occlusion: true, crowd: 1}
}
