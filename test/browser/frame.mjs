import {createRequire} from 'node:module'
import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
const {chromium} = createRequire(import.meta.url)('playwright')
// Embedded in a sandboxed frame, where storage and pointer lock are refused.
const file = readFileSync(new URL('../../dist/Halyard.html', import.meta.url)), server = createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(q.url === '/game' ? file : '<!doctype html><body style="margin:0"><iframe src="/game" sandbox="allow-scripts" style="border:0;width:720px;height:440px"></iframe>') })
await new Promise(r => server.listen(0, '127.0.0.1', r))
const browser = await chromium.launch({args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']}), page = await browser.newPage({viewport: {width: 720, height: 440}}), errors = []; let failed = 0
page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message))
const check = (ok, text, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} frame: ${text}${detail === '' ? '' : ' ' + JSON.stringify(detail)}`) }
try {
  await page.goto(`http://127.0.0.1:${server.address().port}/`); const frame = page.frames().find(f => f.url().endsWith('/game')), view = v => frame.waitForFunction(v => document.body.dataset.view === v, v, {timeout: 60000})
  await view('menu'); check(true, 'reaches the menu without storage')
  await frame.locator('#hoist button').filter({hasText: 'Free line'}).click(); await view('play'); await page.waitForTimeout(2500)
  check(await frame.evaluate(() => document.querySelector('#sheet').hidden && !document.pointerLockElement), 'keeps playing when pointer lock is refused')
  await page.keyboard.press('p'); await frame.waitForFunction(() => !document.querySelector('#sheet').hidden); check(true, 'P pauses')
} catch (e) { check(false, 'finished', e.message.slice(0, 300)) }
check(!errors.length, 'no page errors', errors.length ? errors : ''); await browser.close(); server.close(); process.exitCode = failed ? 1 : 0
