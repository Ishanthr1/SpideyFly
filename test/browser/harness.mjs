import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {join, dirname} from 'node:path'
import {mkdirSync} from 'node:fs'
const {chromium} = createRequire(import.meta.url)('playwright')
const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '../..')
export const near = (a, b, e) => Math.abs(a - b) <= e
// Opens the test build with its clock stopped; `pilot.run(seconds, input, draw)`
// then plays exact frames. Any console error fails the part.
export async function open(name, {width = 1280, height = 720, touch = false, low = false} = {}) {
  const browser = await chromium.launch({args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']})
  const context = await browser.newContext({viewport: {width, height}, hasTouch: touch, isMobile: touch}), page = await context.newPage(), errors = []
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 500)) }); page.on('pageerror', e => errors.push(e.message))
  // Parts that judge play, not pictures, draw at Low so they finish sooner.
  if (low) await page.addInitScript(() => { try { const d = JSON.parse(localStorage.getItem('halyard.v1') || '{}'); d.settings = {quality: 'low', resolution: .5, ...d.settings}; localStorage.setItem('halyard.v1', JSON.stringify(d)) } catch {} })
  await page.goto('file://' + join(root, 'dist/Halyard.test.html') + '#capture')
  await page.waitForFunction('window.pilot||document.querySelector("#load.fail")', null, {timeout: 60000})
  await page.addScriptTag({path: join(here, 'bot.js')})
  let failed = 0
  const check = (ok, text, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${text}${detail === '' ? '' : ' ' + JSON.stringify(detail)}`) }
  return {
    page, check, play: (f, a) => page.evaluate(f, a),
    async shot(n) { mkdirSync(join(root, 'test/shots'), {recursive: true}); await page.waitForTimeout(420); await page.screenshot({path: join(root, 'test/shots', n + '.png'), timeout: 60000}) },
    async close() { check(!errors.length, 'no console errors', errors.length ? errors.slice(0, 3) : ''); await browser.close(); process.exitCode = failed ? 1 : 0 }
  }
}
