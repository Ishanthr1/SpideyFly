// Bundles the game into one HTML file that runs offline, from disk or a server.
//   node scripts/build.mjs          dist/Halyard.html
//   node scripts/build.mjs --test   dist/Halyard.test.html, with window.pilot
import {build} from 'esbuild'
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs'
const root = new URL('../', import.meta.url), at = p => new URL(p, root), test = process.argv.includes('--test')
const font = (family, pkg, file, weight) => `@font-face{font-family:"${family}";font-weight:${weight};font-display:block;src:url(data:font/woff2;base64,${readFileSync(at(`node_modules/@fontsource/${pkg}/files/${file}`)).toString('base64')}) format("woff2")}`
const fonts = font('Dela Gothic One', 'dela-gothic-one', 'dela-gothic-one-latin-400-normal.woff2', 400) + [400, 600, 700].map(w => font('Familjen Grotesk', 'familjen-grotesk', `familjen-grotesk-latin-${w}-normal.woff2`, w)).join('')
const js = await build({
  entryPoints: [at('src/main.js').pathname], bundle: true, write: false, format: 'iife', target: 'es2022', minify: !test, legalComments: 'none', loader: {'.bin': 'binary', '.webp': 'binary'}, define: {DEBUG: String(test)}
})
const css = await build({stdin: {contents: readFileSync(at('src/style.css'), 'utf8'), loader: 'css'}, write: false, minify: true})
const notice = `<!--
Halyard. MIT licence, see LICENSE.
Includes three.js, (c) three.js authors, MIT. Dela Gothic One and Familjen Grotesk, SIL Open Font License 1.1.
Engineering reference: AEGIS by Mnilax, https://github.com/Mnilax/aegis https://x.com/mnilax

${['three', 'dela-gothic-one', 'familjen-grotesk', 'aegis'].map(n => `== ${n} ==\n` + readFileSync(at(`licenses/${n}.txt`), 'utf8').replace(/-->/g, '->').trim()).join('\n\n')}
-->\n`
let html = readFileSync(at('src/index.html'), 'utf8')
// Function replacements, so "$&" inside the bundle is left alone.
html = html.replace('/*STYLE*/', () => fonts + css.outputFiles[0].text).replace('//!GAME', () => js.outputFiles[0].text.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--')).replace('</html>', () => notice + '</html>')
// Hosts look for <head> near the top and refuse to run the page without it.
if (!/^<!doctype html>\s*<html[^>]*>\s*<head>/i.test(html)) throw Error('dist page must open with <html><head>')
mkdirSync(at('dist/'), {recursive: true})
const name = test ? 'dist/Halyard.test.html' : 'dist/Halyard.html'
writeFileSync(at(name), html); console.log(name, (html.length / 1048576).toFixed(2) + ' MB')
