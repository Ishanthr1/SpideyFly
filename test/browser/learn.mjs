import {open} from './harness.mjs'
const {check, play, shot, close} = await open('learn', {width: 960, height: 540, low: true})
await play(() => { pilot.begin('learn'); pilot.run(1) }); await shot('lesson')
const r = await play(() => {
  const P = pilot, V = P.T.Vector3, b = P.body, seen = []; let t = 0, next = 0, n = 0
  const up = (y = 95, vy = 0) => { b.reset(new V(91, y, 330 - (n++ % 3) * 60), 0); b.vel.set(0, vy, -20); P.rigging.snap(0, -.1) }
  const title = () => document.querySelector('#lesson strong')?.textContent || ''
  while (t < 150 && P.school.active) {
    const k = title(), i = {x: 0, z: 1}; if (seen.at(-1) !== k) { seen.push(k); next = 0 }
    const fly = () => { if (b.state === 'swing') { const l = b.line, a = Math.atan2(-((l.pivot.x - b.pos.x) * l.course.x + (l.pivot.z - b.pos.z) * l.course.z), Math.max(.1, l.pivot.y - b.pos.y)); i.swing = !(b.vel.y > 2 && a > .6) } else i.swing = b.vel.y < 3; if (b.grounded || b.pos.y < 6) up() }
    if (/Hold a line|Let go/.test(k)) fly()
    else if (/Dive/.test(k)) { if (b.grounded || b.pos.y < 6) up(); if (b.pos.y > 60) i.dive = true; else i.swing = true }
    else if (/where you point/.test(k)) { if (t > next) { up(60, 2); P.rigging.snap(.45 + (n % 4) * .1, -.1); next = t + 3.5; i.wait = 1 } else if (P.hook && b.state === 'air') i.hookEdge = i.hook = true }
    else if (/Leave faster/.test(k)) { if (t > next) { up(60, 2); P.rigging.snap(.45 + (n % 4) * .1, -.1); next = t + 3.5 } else if (P.hook && b.state === 'air') i.hookEdge = i.hook = true; if (b.state === 'perch' || b.state === 'zip' && b.zip && b.pos.distanceTo(b.zip.target) < 4) i.jumpEdge = i.jump = true }
    else if (/Two lines/.test(k)) { if (t > next) { up(); next = t + 2.5; } else if (b.pulls > 0 && b.age > .3) i.pullEdge = true }
    else if (/flags/.test(k)) { if (b.pos.y < 45 || b.grounded) up(110, 8); if (!P.motion.trick) i.trickEdge = true }
    else if (/wall/.test(k)) { if (t > next) { const w = P.plan.buildings.find(q => q.x > 100 && q.h > 30 && q.z > 120 && q.z < 330); b.reset(new V(w.x - w.w / 2 - 6, 1, w.z), -Math.PI / 2); P.rigging.snap(-Math.PI / 2, 0); next = t + 4 } if (b.state === 'wall' && b.age > .4) i.jumpEdge = i.jump = true; i.sprint = true }
    P.run(1 / 60, i, false); t += 1 / 60
  }
  P.run(1, {}, false); return {t: +t.toFixed(1), seen, open: P.ui.open, learned: P.save.data.learned}
})
check(r.learned && r.open === 'done', 'all eight lessons can be finished', r)
await close()
