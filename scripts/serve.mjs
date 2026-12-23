import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
const port = +process.env.PORT || 4173, file = new URL('../dist/Halyard.html', import.meta.url)
createServer(async (req, res) => {
  if (new URL(req.url, 'http://x').pathname !== '/') { res.writeHead(404).end(); return }
  try { const body = await readFile(file); res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'}).end(body) }
  catch { res.writeHead(503, {'content-type': 'text/plain'}).end('Run npm run build first.') }
}).listen(port, '127.0.0.1', () => console.log(`Halyard: http://localhost:${port}`))
