import {open} from './harness.mjs'
const {check, play, shot, close} = await open('watch', {width: 960, height: 540, low: true})
const r = await play(() => {
  const P = pilot, V = P.T.Vector3; P.begin('watch'); const log = []; let t = 0, last = 0
  while (t < 75 && !P.watch.over && P.watch.wave < 7) {
    const b = P.body, ts = P.watch.targets, i = {x: 0, z: 1, swing: b.vel.y < 4 && b.state === 'air', jump: (t * 2 | 0) % 2 === 0}
    if (ts.length) { const n = ts.map(x => [x.position.distanceTo(b.pos), x]).sort((p, q) => p[0] - q[0])[0][1], dx = n.position.x - b.pos.x, dz = n.position.z - b.pos.z; P.rigging.yaw = Math.atan2(-dx, -dz); P.rigging.pitch = Math.atan2(n.position.y - b.pos.y, Math.hypot(dx, dz)); if (P.hook?.foe && b.state !== 'strike') i.hookEdge = i.hook = true }
    P.run(1 / 60, i, false); t += 1 / 60; if (P.watch.wave !== last) { last = P.watch.wave; log.push([last, +t.toFixed(1), P.watch.health]) }
  }
  return {t: +t.toFixed(1), wave: P.watch.wave, over: P.watch.over, kills: P.watch.kills, log}
})
check(r.wave === 7 && r.kills === 34, 'six waves can be cleared', r)
const b = await play(() => {
  const P = pilot, V = P.T.Vector3; P.run(1, {}, false); const B = P.watch.boss; if (!B) return {boss: false}
  for (const p of B.pods) while (!p.off) P.watch.strike(p, new V(0, 0, -1)); P.run(2, {}, false); const hits = []
  for (let k = 0; k < 6 && !B.heart.off; k++) { const h = B.heart.position; P.body.reset(new V(h.x + 20, h.y - 9, h.z + 20), 0); const d = new V().subVectors(h, P.body.pos); P.rigging.snap(Math.atan2(-d.x, -d.z), .3); P.run(.12, {}, false); hits.push(!!P.hook?.foe); P.run(1 / 60, {hookEdge: true}, false); P.run(1, {}, false) }
  P.run(12, {}, false); P.run(.1); return {boss: true, hits, over: P.watch.over, open: P.ui.open, title: document.querySelector('#sheet h2')?.textContent}
})
check(b.boss && b.over && b.open === 'done' && /gets through/.test(b.title), 'the Collector can be brought down', b); await shot('watch-won')
const lost = await play(() => { const P = pilot; P.begin('watch'); P.run(3, {}, false); let t = 0; while (!P.watch.over && t < 90) { P.run(.5, {}, false); t += .5 } P.run(3, {}, false); return {t, over: P.watch.over, open: P.ui.open, health: P.watch.health} })
check(lost.over && lost.open === 'done' && lost.health === 0, 'standing still loses', lost)
await close()
