import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {readFileSync} from 'node:fs'
const {chromium} = createRequire(import.meta.url)('playwright')
// The file people get: real clock, real clicks, no test hooks, no network.
const browser = await chromium.launch({args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']})
const page = await browser.newPage({viewport: {width: 480, height: 300}}), errors = [], asked = []; let failed = 0
const check = (ok, text, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} release: ${text}${detail === '' ? '' : ' ' + JSON.stringify(detail)}`) }
page.setDefaultTimeout(15000)
page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)) }); page.on('pageerror', e => errors.push(e.message)); page.on('request', r => { if (/^https?:/.test(r.url())) asked.push(r.url()) })
const head = readFileSync(new URL('../../dist/Halyard.html', import.meta.url), 'utf8').slice(0, 400); check(/^<!doctype html>\s*<html[^>]*>\s*<head>/i.test(head), 'opens with <html><head>, so hosts will run it')
await page.goto('file://' + fileURLToPath(new URL('../../dist/Halyard.html', import.meta.url)))
await page.waitForFunction(() => document.body.dataset.view === 'menu', null, {timeout: 60000}); check(true, 'reaches the menu')
check(await page.evaluate(() => !('pilot' in window)), 'no test hooks')
await page.locator('#hoist button').filter({hasText: 'Free line'}).click(); await page.waitForFunction(() => document.body.dataset.view === 'play'); check(true, 'Free line starts')
await page.keyboard.down('w'); await page.keyboard.down('Space'); await page.waitForTimeout(1500); await page.keyboard.up('Space'); await page.keyboard.down('Shift'); await page.waitForTimeout(5000); await page.keyboard.up('Shift'); await page.keyboard.up('w')
await page.keyboard.press('p'); await page.waitForFunction(() => !document.querySelector('#sheet').hidden); check(true, 'pauses')
await page.locator('#sheet button').filter({hasText: 'Main menu'}).click(); await page.waitForFunction(() => document.body.dataset.view === 'menu'); check(true, 'returns to the menu')
const s = await page.evaluate(() => JSON.parse(localStorage.getItem('halyard.v1') || '{}').stats); check(s?.distance > 0 && s?.time > 0, 'progress is saved', s) // how far depends on how fast this machine draws
check(!asked.length, 'nothing is fetched', asked.length ? asked : ''); check(!errors.length, 'no console errors', errors.length ? errors : '')
await browser.close(); process.exitCode = failed ? 1 : 0
