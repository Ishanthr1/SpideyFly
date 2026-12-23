import {open} from './harness.mjs'
const {page, check, play, shot, close} = await open('touch', {width: 844, height: 390, touch: true})
await play(() => pilot.run(.4)); await shot('touch-menu')
const clear = await play(() => { const c = [...document.querySelectorAll('#hoist button')].map(b => b.getBoundingClientRect()), t = document.querySelector('#tail').getBoundingClientRect(); return c.length === 8 && c.every(r => r.bottom <= innerHeight && r.top >= 0 && !(r.right > t.left && r.left < t.right && r.bottom > t.top)) })
check(clear, 'all eight menu flags are on screen and uncovered')
await play(() => { pilot.begin('free'); pilot.run(.4) })
const box = async q => page.locator(q).boundingBox(), names = ['#stick', ...['line', 'jump', 'hook', 'dive', 'pull', 'trick'].map(n => `#touch [data-hold=${n}]`), '#touch .stop']
async function controls(label, w, h) {
  const hit = []; for (const n of names) hit.push([n, await box(n)])
  check(hit.every(([, b]) => b && b.x >= 0 && b.y >= 0 && b.x + b.width <= w + 1 && b.y + b.height <= h + 1), `${label}: every control is on screen`)
  const over = []; for (let i = 0; i < hit.length; i++) for (let j = i + 1; j < hit.length; j++) { const a = hit[i][1], b = hit[j][1]; if (a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1) over.push([hit[i][0], hit[j][0]]) }
  check(!over.length, `${label}: none overlap`, over.length ? over : ''); return hit
}
await page.setViewportSize({width: 390, height: 844}); await play(() => pilot.run(.05)); await controls('portrait', 390, 844)
await play(() => { pilot.begin('learn'); pilot.run(.6) }); const low = await box('#lesson'), top = await box('#touch [data-hold=dive]'); check(low.y + low.height < top.y && low.x >= 0 && low.x + low.width <= 391, 'portrait: the lesson clears the controls'); await shot('touch-portrait')
await page.setViewportSize({width: 844, height: 390}); await play(() => { pilot.begin('free'); pilot.run(.4) }); const hit = await controls('landscape', 844, 390)
const cdp = await page.context().newCDPSession(page), at = b => ({x: b.x + b.width / 2, y: b.y + b.height / 2}), press = (type, ...p) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints: p.map((q, id) => ({...q, id}))})
const s = at(hit[0][1]), l = at(hit[1][1])
await press('touchStart', {x: s.x, y: s.y - 34}); await play(() => { pilot.rigging.yaw = 0; pilot.run(.4, null, false) }); check(await play(() => pilot.body.vel.length() > 2), 'the stick walks')
await play(() => { pilot.body.reset(new pilot.T.Vector3(91, 38, 210), 0); pilot.body.vel.set(0, -4, -22); pilot.rigging.snap(0, -.1); pilot.run(.05, null, false) })
await press('touchStart', {x: s.x, y: s.y - 34}, l); await play(() => { pilot.run(.2, null, false); pilot.run(.05) }); check(await play(() => pilot.body.state === 'swing'), 'stick and Swing together hold a line', await play(() => pilot.body.state)); await shot('touch-play')
const yaw = await play(() => pilot.rigging.yaw); await press('touchEnd'); await press('touchStart', {x: 420, y: 150}); await press('touchMove', {x: 520, y: 150}); await play(() => pilot.run(.1, null, false)); await press('touchEnd')
check(Math.abs(await play(() => pilot.rigging.yaw) - yaw) > .1, 'dragging looks round')
await page.locator('#touch .stop').tap(); check(await play(() => pilot.ui.open === 'pause'), 'the pause button works'); await play(() => pilot.run(.05)); await shot('touch-pause')
await close()
