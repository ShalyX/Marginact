import { createServer } from 'node:http'
import { createReadStream } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { extname, resolve, relative, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'
const built = process.argv[2] === 'dist'
const root = fileURLToPath(new URL(built ? './dist/' : './', import.meta.url))
const adapterRoot = built ? resolve(root, 'pilot/adapter') : fileURLToPath(new URL('../examples/one-parameter/', import.meta.url))
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.gno': 'text/plain; charset=utf-8', '.toml': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.webp': 'image/webp', '.mp4': 'video/mp4', '.vtt': 'text/vtt; charset=utf-8',
}

async function serveVideo(file, request, response) {
  const { size } = await stat(file)
  const headers = { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' }
  let start = 0
  let end = size - 1
  if (request.headers.range) {
    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range)
    if (range?.[1]) {
      start = Number(range[1])
      if (range[2]) end = Math.min(end, Number(range[2]))
    } else if (range?.[2]) {
      start = Math.max(0, size - Number(range[2]))
    }
    if (!range || (!range[1] && !range[2]) || start > end) {
      response.writeHead(416, { ...headers, 'Content-Range': 'bytes */' + size }).end()
      return
    }
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`
  }
  headers['Content-Length'] = end - start + 1
  response.writeHead(request.headers.range ? 206 : 200, headers)
  if (request.method === 'HEAD') {
    response.end()
    return
  }
  const stream = createReadStream(file, { start, end })
  stream.on('error', error => response.destroy(error))
  response.on('close', () => stream.destroy())
  stream.pipe(response)
}
const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname)
    const asset = pathname.startsWith('/assets/') || pathname.startsWith('/src/')
    const proof = pathname === '/proof' || pathname === '/proof/' || pathname === '/proof/index.html'
    const pilot = pathname === '/pilot' || pathname === '/pilot/' || pathname === '/pilot/index.html'
    const adapter = /^\/pilot\/adapter\/(parameter\.gno|gnomod\.toml|README\.md)$/.exec(pathname)
    const base = adapter ? adapterRoot : root
    const name = adapter?.[1] ?? (asset ? '.' + pathname : proof ? 'proof/index.html' : pilot ? 'pilot/index.html' : 'index.html')
    const file = resolve(base, name)
    const local = relative(base, file)
    if (local.startsWith('..') || isAbsolute(local) || !types[extname(file)]) {
      response.writeHead(404).end()
      return
    }
    if (extname(file) === '.mp4') {
      await serveVideo(file, request, response)
      return
    }
    const bytes = await readFile(file)
    response.writeHead(200, { 'Content-Type': types[extname(file)], 'Cache-Control': 'no-cache' }).end(bytes)
  } catch {
    response.writeHead(404).end()
  }
})
server.listen(Number(process.env.MARGINACT_PORT || 4173), '127.0.0.1', () => {
  console.log('Marginact Studio at http://127.0.0.1:' + server.address().port)
})
