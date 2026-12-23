import {open} from './harness.mjs'
const {page, check, play, shot, close} = await open('menu')
await play(() => pilot.run(.5)); await shot('menu')
for (const id of ['post', 'rigs', 'settings', 'manual', 'credits']) {
  await page.locator(`#hoist button`).filter({hasText: {post: 'Parcel post', rigs: 'Rigging', settings: 'Settings', manual: 'Manual', credits: 'Credits'}[id]}).click()
  const r = await play(() => ({open: pilot.ui.open, text: document.querySelector('#sheet').innerText.length, over: document.querySelector('#sheet').scrollWidth - document.querySelector('#sheet').clientWidth}))
  check(r.open === id && r.text > 60 && r.over <= 1, `${id} sheet opens and fits`, r)
  if (id === 'credits') check(await page.locator('#sheet a[href="https://github.com/Mnilax/aegis"]').count() === 1 && await page.locator('#sheet a[href="https://x.com/mnilax"]').count() === 1, 'AEGIS is credited with both links')
  await page.keyboard.press('Escape')
  check(await play(() => pilot.ui.open === null || pilot.ui.open === undefined), `${id} closes with Escape`)
}
const rig = await play(() => { pilot.save.data.lanterns = Array.from({length: 24}, (_, i) => i); pilot.game.wear('gannet'); pilot.run(1 / 60, {}, false); return {rig: pilot.hero.rig.id, dive: pilot.body.rig.dive, reach: pilot.body.rig.reach} })
check(rig.rig === 'gannet' && rig.dive > 1 && rig.reach < 1, 'a rig changes how Tern flies', rig)
await play(() => pilot.command('hour')); const hour = await play(() => pilot.view.hour)
await page.reload(); await page.waitForFunction('window.pilot', null, {timeout: 60000})
check(await play(h => pilot.view.hour === h && pilot.hero.rig.id === 'gannet', hour), 'hour and rig survive a reload', hour)
await page.setViewportSize({width: 900, height: 620}); await play(() => pilot.run(1 / 30))
check(await play(() => Math.abs(pilot.camera.aspect - 900 / 620) < .01 && document.querySelector('#hud').clientWidth === 900), 'resizes')
await close()
