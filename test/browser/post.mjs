import {open} from './harness.mjs'
// A bot flies the rounds with ordinary controls. Usage: post.mjs milk canal
const ids = process.argv.slice(2); if (!ids.length) ids.push('milk', 'canal')
const {check, play, shot, close} = await open('post ' + ids.join(' '), {width: 960, height: 540, low: true})
for (const id of ids) {
  const r = await play(id => { const P = pilot; P.begin('post', id); P.run(3.3, {}, false); const w = bot.chase(() => P.post.goal, 170, () => !P.post.run || P.post.run.done); const run = P.post.run; return {done: !!run?.done, time: +run?.time.toFixed(1), hoop: run?.next, of: run?.l.hoops.length, gold: run?.l.gold, bronze: run?.l.bronze, wall: Math.round(w.wall / 1000)} }, id)
  check(r.done, `${id} can be flown to the end`, r)
}
const end = await play(() => { pilot.run(1.6, {}, false); pilot.run(.1); return {open: pilot.ui.open, best: Object.keys(pilot.save.data.posts).length} })
check(end.open === 'done' && end.best === ids.length, 'the result is shown and kept', end); await shot('result-' + ids[0])
await close()
