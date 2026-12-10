// What a file is from its bytes, not its name: type sniffing, image dimensions, safe names and storage paths, as the console stores them.
import { randomUUID } from 'node:crypto'
import { ToolError } from './errors.ts'
import { fileKindLabel } from './registry.ts'

/** What a record's file field holds, the same shape the console writes. */
export type FileRef = { path: string; name: string; type: string; size: number; width: number | null; height: number | null }

/** True for a stored file value, as opposed to an empty field or anything malformed. */
export const isFileRef = (value: unknown): value is FileRef =>
  typeof value === 'object' && value !== null && typeof (value as FileRef).path === 'string' && typeof (value as FileRef).name === 'string' && typeof (value as FileRef).type === 'string' && typeof (value as FileRef).size === 'number'

/** Largest file sent inline as base64: Vercel and the MCP SDK cap request bodies near 4 MB, and base64 adds a third. */
export const MAX_INLINE_BYTES = 2 * 1024 * 1024

const EXTENSIONS: Record<string, string[]> = {
  'image/jpeg': ['jpg', 'jpeg'],
  'image/png': ['png'],
  'image/webp': ['webp'],
  'image/gif': ['gif'],
  'image/svg+xml': ['svg'],
  'application/pdf': ['pdf'],
}

const ascii = (b: Uint8Array, start: number, end: number) => String.fromCharCode(...b.subarray(start, end))
const u16be = (b: Uint8Array, i: number) => ((b[i] ?? 0) << 8) | (b[i + 1] ?? 0)
const u16le = (b: Uint8Array, i: number) => (b[i] ?? 0) | ((b[i + 1] ?? 0) << 8)
const u24le = (b: Uint8Array, i: number) => u16le(b, i) | ((b[i + 2] ?? 0) << 16)
const u32be = (b: Uint8Array, i: number) => ((b[i] ?? 0) * 2 ** 24) + (((b[i + 1] ?? 0) << 16) | ((b[i + 2] ?? 0) << 8) | (b[i + 3] ?? 0))

// SVG is text, so it is recognised by its root element near the start, never by name.
function looksLikeSvg(bytes: Uint8Array): boolean {
  const head = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, 4096)).replace(/^﻿/, '').trimStart().toLowerCase()
  return head.startsWith('<') && head.includes('<svg') && !head.includes('<html')
}

/** The file's real MIME type from its signature, or null for anything that isn't one of the types the console stores. */
export function sniffType(bytes: Uint8Array): string | null {
  if (bytes.length >= 8 && ascii(bytes, 1, 4) === 'PNG' && bytes[0] === 0x89) return 'image/png'
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes.length >= 6 && (ascii(bytes, 0, 6) === 'GIF87a' || ascii(bytes, 0, 6) === 'GIF89a')) return 'image/gif'
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') return 'image/webp'
  if (bytes.length >= 5 && ascii(bytes, 0, 5) === '%PDF-') return 'application/pdf'
  if (looksLikeSvg(bytes)) return 'image/svg+xml'
  return null
}

// Walks JPEG segments to the first frame header, which holds the size.
function jpegSize(b: Uint8Array): { width: number; height: number } | null {
  let i = 2
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null
    const marker = b[i + 1] ?? 0
    if (marker === 0xff) {
      i++
      continue
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      i += 2
      continue
    }
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { height: u16be(b, i + 5), width: u16be(b, i + 7) }
    i += 2 + u16be(b, i + 2)
  }
  return null
}

function webpSize(b: Uint8Array): { width: number; height: number } | null {
  const chunk = ascii(b, 12, 16)
  if (chunk === 'VP8X' && b.length >= 30) return { width: 1 + u24le(b, 24), height: 1 + u24le(b, 27) }
  if (chunk === 'VP8L' && b.length >= 25) {
    const [b1, b2, b3, b4] = [b[21] ?? 0, b[22] ?? 0, b[23] ?? 0, b[24] ?? 0]
    return { width: 1 + (((b2 & 0x3f) << 8) | b1), height: 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6)) }
  }
  if (chunk === 'VP8 ' && b.length >= 30) return { width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff }
  return null
}

/** Pixel size of a raster image, or nulls for PDFs, SVGs and anything unreadable, like the console's upload. */
export function imageSize(bytes: Uint8Array, type: string): { width: number | null; height: number | null } {
  let size: { width: number; height: number } | null = null
  if (type === 'image/png' && bytes.length >= 24) size = { width: u32be(bytes, 16), height: u32be(bytes, 20) }
  else if (type === 'image/gif' && bytes.length >= 10) size = { width: u16le(bytes, 6), height: u16le(bytes, 8) }
  else if (type === 'image/jpeg') size = jpegSize(bytes)
  else if (type === 'image/webp') size = webpSize(bytes)
  return size && size.width > 0 && size.height > 0 ? size : { width: null, height: null }
}

/** The name to store: a given or derived name, trimmed, with an extension that matches the real type. */
export function fileNameFor(name: string | undefined, type: string): string {
  // Control characters and slashes become spaces, so a name can't carry a path or hidden characters.
  const visible = [...(name ?? '')].map((c) => (c < ' ' || c === '\u007f' || c === '/' || c === '\\' ? ' ' : c)).join('')
  const clean = visible.replace(/\s+/g, ' ').trim().slice(-150)
  const extensions = EXTENSIONS[type] ?? []
  const ext = clean.split('.').pop()?.toLowerCase() ?? ''
  if (clean && clean.includes('.') && extensions.includes(ext)) return clean
  return `${clean.replace(/\.+$/, '') || 'file'}.${extensions[0] ?? 'bin'}`
}

/** `<projectId>/<random>/<safe name>`: the first folder is what the storage policies check, as in the console. */
export function storagePath(projectId: string, fileName: string): string {
  const safe =
    fileName
      .normalize('NFKD')
      .replace(/[^\w.-]+/g, '-')
      .replace(/-{2,}/g, '-')
      .replace(/^[-.]+|-+$/g, '')
      .slice(-100) || 'file'
  return `${projectId}/${randomUUID()}/${safe}`
}

/** Title for a record made from a file: the name without extension, separators turned into spaces. */
export function titleFromFileName(name: string): string {
  return name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || name
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`
}

/** One-line description such as "PNG · 1.2 MB · 1200×800", as the console shows it. */
export function fileSummary(ref: Pick<FileRef, 'type' | 'size' | 'width' | 'height'>): string {
  const size = ref.width && ref.height ? ` · ${ref.width}×${ref.height}` : ''
  return `${fileKindLabel(ref.type)} · ${formatBytes(ref.size)}${size}`
}

/** Bytes from base64 (a data: URL is fine too), refusing anything malformed or over `max` before decoding all of it. */
export function decodeBase64(text: string, max = MAX_INLINE_BYTES): Uint8Array {
  const body = text.trim().replace(/^data:[^,]*;base64,/i, '').replace(/\s+/g, '')
  if (!body) throw new ToolError('content_base64 is empty.')
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(body)) throw new ToolError('content_base64 is not valid base64.')
  if (Math.floor((body.length * 3) / 4) > max + 2) {
    throw new ToolError(`The file is over ${formatBytes(max)}, the most that can be sent inline. Pass a public https link to it as url instead.`)
  }
  return new Uint8Array(Buffer.from(body, body.includes('-') || body.includes('_') ? 'base64url' : 'base64'))
}

/** Why these bytes can't go into a field with these limits, or null when they can. */
export function fileProblem(bytes: Uint8Array, type: string | null, accept: readonly string[], maxBytes: number): string | null {
  const allowed = accept.map(fileKindLabel).join(', ')
  if (bytes.length === 0) return 'The file is empty.'
  if (!type || !accept.includes(type)) return `The file isn't an accepted type. Accepted: ${allowed}${type ? `; this one is ${fileKindLabel(type)}` : ''}.`
  if (bytes.length > maxBytes) return `The file is ${formatBytes(bytes.length)}; the limit is ${formatBytes(maxBytes)}.`
  return null
}
