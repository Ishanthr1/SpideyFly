// node scripts/test.mjs            physics, routes and scoring, in Node
// node scripts/test.mjs --browser  also builds the test page and plays it
import {spawn} from 'node:child_process'
import {availableParallelism} from 'node:os'
const browser = process.argv.includes('--browser')
const run = args => new Promise(done => { const t = Date.now(), p = spawn(process.execPath, args, {stdio: ['ignore', 'pipe', 'pipe']}); let out = ''; p.stdout.on('data', d => out += d); p.stderr.on('data', d => out += d); p.on('close', code => { console.log(`\n--- ${args.join(' ')} (${((Date.now() - t) / 1000).toFixed(1)} s) ${code ? 'FAILED' : 'passed'}\n${out.trim()}`); done(code || 0) }) })
const jobs = [['test/body.mjs'], ['test/routes.mjs']]
if (browser) {
  if (await run(['scripts/build.mjs', '--test']) || await run(['scripts/build.mjs'])) process.exit(1)
  jobs.push(['test/browser/watch.mjs'], ['test/browser/learn.mjs'], ['test/browser/post.mjs', 'night'], ['test/browser/post.mjs', 'milk', 'canal'], ['test/browser/post.mjs', 'lantern', 'crane', 'exchange'], ['test/browser/keys.mjs'], ['test/browser/menu.mjs'], ['test/browser/touch.mjs'], ['test/browser/release.mjs'], ['test/browser/frame.mjs'])
}
// Every part is its own process with its own page. Software rendering is
// heavy, so leave a core free.
let bad = 0; const next = async () => { for (let j; (j = jobs.shift());) bad += await run(j) }
await Promise.all(Array.from({length: Math.max(1, Math.min(3, availableParallelism() - 1))}, next))
console.log(bad ? '\nFAILED' : '\nPASS'); process.exit(bad ? 1 : 0)
