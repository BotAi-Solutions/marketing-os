// File-upload rules shared by both backends and the UI: type/size checks, storage paths and image dimensions.
import type { FileField, FileRef } from '@/lib/schema'

// Browsers sometimes leave File.type empty (often for SVG); fall back to the extension.
const BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
}

const extensionOf = (name: string) => name.split('.').pop()?.toLowerCase() ?? ''

export function mimeTypeOf(file: File): string {
  return file.type || BY_EXTENSION[extensionOf(file.name)] || 'application/octet-stream'
}

export const isImage = (ref: Pick<FileRef, 'type'>) => ref.type.startsWith('image/')
export const isPdf = (ref: Pick<FileRef, 'type'>) => ref.type === 'application/pdf'

// Short human label for a MIME type, e.g. "PNG" or "PDF".
export function fileKindLabel(type: string): string {
  if (type === 'image/svg+xml') return 'SVG'
  if (type === 'image/jpeg') return 'JPG'
  return (type.split('/')[1] ?? type).toUpperCase()
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`
}

// Returns why a file can't go into this field, or null when it can.
export function fileProblem(field: FileField, file: File): string | null {
  const type = mimeTypeOf(file)
  if (!field.accept.includes(type)) return `${file.name} isn't an accepted type (${field.accept.map(fileKindLabel).join(', ')}).`
  if (file.size > field.maxBytes) return `${file.name} is ${formatBytes(file.size)}; the limit is ${formatBytes(field.maxBytes)}.`
  if (file.size === 0) return `${file.name} is empty.`
  return null
}

// `<projectId>/<random>/<safe name>`: the first folder is what storage policies check, the random folder avoids clashes.
export function storagePath(projectId: string, fileName: string): string {
  const safe =
    fileName
      .normalize('NFKD')
      .replace(/[^\w.-]+/g, '-')
      .replace(/-{2,}/g, '-')
      .replace(/^[-.]+|-+$/g, '')
      .slice(-100) || 'file'
  return `${projectId}/${crypto.randomUUID()}/${safe}`
}

// Title for a record created from a file: the name without extension, with separators turned into spaces.
export function titleFromFileName(name: string): string {
  const base = name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim()
  return base || name
}

// Pixel size of a raster image, or nulls for PDFs, SVGs without intrinsic size, or unreadable files.
export async function imageSize(file: File, type: string): Promise<{ width: number | null; height: number | null }> {
  if (!type.startsWith('image/') || type === 'image/svg+xml') return { width: null, height: null }
  try {
    const bitmap = await createImageBitmap(file)
    const size = { width: bitmap.width, height: bitmap.height }
    bitmap.close()
    return size
  } catch {
    return { width: null, height: null }
  }
}

// Builds the FileRef stored on the record once the bytes are uploaded.
export async function fileRefFor(path: string, file: File): Promise<FileRef> {
  const type = mimeTypeOf(file)
  return { path, name: file.name, type, size: file.size, ...(await imageSize(file, type)) }
}

// Starts a browser download for a (signed or blob) URL; the backend's URL already carries the original file name.
export function triggerDownload(url: string, name: string) {
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.rel = 'noopener'
  document.body.append(link)
  link.click()
  link.remove()
}

// One-line description such as "PNG · 1.2 MB · 1200×800".
export function fileSummary(ref: FileRef): string {
  const size = ref.width && ref.height ? ` · ${ref.width}×${ref.height}` : ''
  return `${fileKindLabel(ref.type)} · ${formatBytes(ref.size)}${size}`
}
