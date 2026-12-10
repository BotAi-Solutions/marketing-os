// Runs a fetch-style app on Node's http server, streaming request and response bodies, for local use of the remote face.
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Readable } from 'node:stream'
import type { HttpApp } from './http.ts'

function toRequest(req: IncomingMessage, signal: AbortSignal): Request {
  const headers = new Headers()
  for (const [name, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) for (const v of value) headers.append(name, v)
    else if (value !== undefined) headers.set(name, value)
  }
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD'
  return new Request(url, {
    method: req.method,
    headers,
    signal,
    ...(hasBody ? { body: Readable.toWeb(req) as ReadableStream, duplex: 'half' } : {}),
  })
}

// Starts listening and resolves with the server once the port is bound; port 0 picks a free one.
export function serveNode(app: HttpApp, port: number, host = '127.0.0.1'): Promise<Server & { url: string }> {
  const server = createServer(async (req, res) => {
    const aborted = new AbortController()
    res.on('close', () => aborted.abort())
    try {
      const response = await app.fetch(toRequest(req, aborted.signal))
      res.writeHead(response.status, response.statusText, [...response.headers].flat())
      if (response.body) Readable.fromWeb(response.body as import('node:stream/web').ReadableStream).pipe(res)
      else res.end()
    } catch (error) {
      console.error('node-http:', error)
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: 'server_error' }))
    }
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => {
      const { port: bound } = server.address() as AddressInfo
      resolve(Object.assign(server, { url: `http://${host === '0.0.0.0' ? 'localhost' : host}:${bound}` }))
    })
  })
}
