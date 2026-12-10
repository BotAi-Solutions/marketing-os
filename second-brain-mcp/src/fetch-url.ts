// Downloads a file from a public https link for upload, refusing private networks (checked at connect time), other ports, too many redirects, slow servers and oversize bodies.
import { lookup, type LookupAddress } from 'node:dns'
import { request, type RequestOptions } from 'node:https'
import { BlockList, isIP } from 'node:net'
import type { Readable } from 'node:stream'
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib'
import { ToolError } from './errors.ts'
import { formatBytes } from './file-bytes.ts'

const MAX_REDIRECTS = 3
const TIMEOUT_MS = 25_000

// Loopback, private, link-local (cloud metadata), carrier-grade NAT, documentation, multicast and reserved ranges, plus IPv6 forms that can wrap them.
// Two lists, because Node also checks an IPv4 address against IPv6 rules in its ::ffff: form, which the mapped-address rule would then block.
const blockedV4 = new BlockList()
const blockedV6 = new BlockList()
for (const [net, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24],
  ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
] as const) blockedV4.addSubnet(net, prefix, 'ipv4')
for (const [net, prefix] of [
  ['::', 127], ['::ffff:0:0', 96], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['100::', 64], ['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8],
] as const) blockedV6.addSubnet(net, prefix, 'ipv6')

/** True for any address a link must not reach from the server. */
export const isBlockedAddress = (address: string): boolean => {
  const family = isIP(address)
  return family === 0 || (family === 6 ? blockedV6.check(address, 'ipv6') : blockedV4.check(address, 'ipv4'))
}

/** Checks a link before any network use: https, default port, no credentials, and no private address written into it. */
export function checkUrl(raw: string): URL {
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    throw new ToolError(`'${raw}' is not a link. Pass a full https:// link to the file.`)
  }
  if (url.protocol !== 'https:') throw new ToolError('Only https:// links can be fetched.')
  if (url.port && url.port !== '443') throw new ToolError('Links on other ports than 443 are not fetched.')
  if (url.username || url.password) throw new ToolError("Links with a user name or password in them aren't fetched.")
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (isIP(host) && isBlockedAddress(host)) throw new ToolError('That link points at a private or reserved address, which the server does not fetch.')
  if (/^(localhost|.*\.localhost|.*\.local|.*\.internal)$/i.test(host)) throw new ToolError('That link points at a private host name, which the server does not fetch.')
  return url
}

// DNS lookup that refuses the connection if any address for the host is private, so a rebinding answer can't slip through between checks.
function safeLookup(hostname: string, options: { all?: boolean }, callback: (error: Error | null, address?: string | LookupAddress[], family?: number) => void) {
  lookup(hostname, { all: true }, (error, addresses) => {
    if (error) return callback(error)
    if (!addresses.length || addresses.some((a) => isBlockedAddress(a.address))) {
      return callback(Object.assign(new Error(`${hostname} resolves to a private or reserved address`), { code: 'EBLOCKED' }))
    }
    if (options.all) return callback(null, addresses)
    const first = addresses[0] as LookupAddress
    callback(null, first.address, first.family)
  })
}

export type Downloaded = { bytes: Uint8Array; url: URL; fileName: string | undefined }

// The file name a server suggests, or the last part of the link's path.
function nameFrom(url: URL, disposition: string | undefined): string | undefined {
  const star = disposition && /filename\*\s*=\s*(?:UTF-8'')?([^;]+)/i.exec(disposition)?.[1]
  const plain = disposition && /filename\s*=\s*"?([^";]+)"?/i.exec(disposition)?.[1]
  const fromHeader = star ?? plain
  const raw = fromHeader ?? url.pathname.split('/').filter(Boolean).pop()
  if (!raw) return undefined
  try {
    return decodeURIComponent(raw.trim())
  } catch {
    return raw.trim()
  }
}

type Hop = { status: number; location?: string; body?: Uint8Array; disposition?: string }

function fetchOnce(url: URL, maxBytes: number, deadline: number): Promise<Hop> {
  return new Promise((resolve, reject) => {
    const remaining = deadline - Date.now()
    if (remaining <= 0) return reject(new ToolError(`The server took longer than ${TIMEOUT_MS / 1000} seconds; try another link.`))
    const options: RequestOptions = {
      method: 'GET',
      lookup: safeLookup as RequestOptions['lookup'],
      timeout: remaining,
      headers: { 'User-Agent': 'second-brain-mcp (file upload)', Accept: 'image/*, application/pdf;q=0.9, */*;q=0.5', 'Accept-Encoding': 'identity' },
    }
    const req = request(url, options, (res) => {
      const status = res.statusCode ?? 0
      if (status >= 300 && status < 400) {
        res.resume()
        return resolve({ status, location: res.headers.location })
      }
      if (status !== 200) {
        res.resume()
        return resolve({ status })
      }
      const length = Number(res.headers['content-length'])
      if (Number.isFinite(length) && length > maxBytes) {
        res.destroy()
        return reject(new ToolError(`The file is ${formatBytes(length)}; the limit is ${formatBytes(maxBytes)}.`))
      }
      const encoding = String(res.headers['content-encoding'] ?? 'identity').toLowerCase()
      const decoders: Record<string, () => Readable> = { gzip: () => res.pipe(createGunzip()), deflate: () => res.pipe(createInflate()), br: () => res.pipe(createBrotliDecompress()), identity: () => res }
      const body = decoders[encoding]?.()
      if (!body) {
        res.destroy()
        return reject(new ToolError(`The server sent the file encoded as '${encoding}', which isn't supported.`))
      }
      const chunks: Buffer[] = []
      let size = 0
      body.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > maxBytes) {
          res.destroy()
          body.destroy()
          reject(new ToolError(`The file is over the ${formatBytes(maxBytes)} limit.`))
          return
        }
        chunks.push(chunk)
      })
      body.on('error', (error) => reject(new ToolError(`The download failed: ${error.message}.`)))
      body.on('end', () => resolve({ status, body: new Uint8Array(Buffer.concat(chunks)), disposition: res.headers['content-disposition'] }))
    })
    // The socket timeout only catches silence; this one also stops a server that trickles bytes past the deadline.
    const slow = () => req.destroy(new ToolError(`The server took longer than ${TIMEOUT_MS / 1000} seconds; try another link.`))
    const timer = setTimeout(slow, remaining)
    req.on('close', () => clearTimeout(timer))
    req.on('timeout', slow)
    req.on('error', (error: NodeJS.ErrnoException) => {
      if (error instanceof ToolError) return reject(error)
      if (error.code === 'EBLOCKED') return reject(new ToolError('That link points at a private or reserved address, which the server does not fetch.'))
      if (error.code === 'ENOTFOUND') return reject(new ToolError(`${url.hostname} could not be found. Check the link.`))
      reject(new ToolError(`Could not download the file: ${error.message}.`))
    })
    req.end()
  })
}

/** Downloads a public file over https, following up to three redirects, each checked like the first link. */
export async function downloadFile(raw: string, maxBytes: number): Promise<Downloaded> {
  const deadline = Date.now() + TIMEOUT_MS
  let url = checkUrl(raw)
  for (let hop = 0; ; hop++) {
    const result = await fetchOnce(url, maxBytes, deadline)
    if (result.body) return { bytes: result.body, url, fileName: nameFrom(url, result.disposition) }
    if (result.location) {
      if (hop >= MAX_REDIRECTS) throw new ToolError(`The link redirected more than ${MAX_REDIRECTS} times.`)
      url = checkUrl(new URL(result.location, url).toString())
      continue
    }
    const hint = result.status === 401 || result.status === 403 ? ' It may need a sign-in; use a public or pre-signed link, or send a small file as content_base64.' : ''
    throw new ToolError(`The link answered HTTP ${result.status} instead of the file.${hint}`)
  }
}
