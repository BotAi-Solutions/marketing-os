// Request validation for the brain API, mirroring brain_documents' rules so callers get clear 400s instead of database errors.
import { crypto } from 'jsr:@std/crypto@1'
import { encodeHex } from 'jsr:@std/encoding@1/hex'

export const DOC_TYPES = {
  product: ['feature_brief', 'roadmap', 'gtm_playbook', 'catalog_summary'],
  marketing: ['campaign', 'pillar_icp', 'hook', 'idea', 'experiment', 'research', 'case_study'],
} as const

export type Source = keyof typeof DOC_TYPES

export type BrainDocument = {
  source: Source
  doc_type: string
  external_id: string
  title: string
  content: string
  metadata: Record<string, unknown>
}

export type SearchInput = {
  query: string
  source: Source | null
  doc_types: string[] | null
  match_count: number
}

export const MAX_DOCUMENTS = 100
const MAX_TITLE_CHARS = 500
const MAX_CONTENT_CHARS = 200_000
const MAX_QUERY_CHARS = 2_000
// Safe in URLs and PostgREST filters; covers keys like 'feature:compare-cards', 'hooks:<uuid>' or 'docs/ROADMAP.md'.
const EXTERNAL_ID = /^[\w.:/@#+=-]{1,200}$/

export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// Accepts { documents: [...] } for a batch or one document's fields at the top level.
export function parseDocuments(body: Record<string, unknown>): BrainDocument[] {
  const batch = Array.isArray(body.documents)
  const raw: unknown[] = batch ? (body.documents as unknown[]) : [body]
  if (raw.length === 0) throw new HttpError(400, 'documents is empty')
  if (raw.length > MAX_DOCUMENTS) throw new HttpError(400, `Send at most ${MAX_DOCUMENTS} documents per call`)
  const docs = raw.map((item, i) => parseDocument(item, batch ? `documents[${i}]` : 'document'))
  const seen = new Set<string>()
  for (const d of docs) {
    const key = `${d.source}:${d.external_id}`
    if (seen.has(key)) throw new HttpError(400, `external_id '${d.external_id}' appears twice for source '${d.source}'`)
    seen.add(key)
  }
  return docs
}

function parseDocument(item: unknown, at: string): BrainDocument {
  if (!isObject(item)) throw new HttpError(400, `${at} must be an object`)
  const source = item.source
  if (source !== 'product' && source !== 'marketing') throw new HttpError(400, `${at}.source must be 'product' or 'marketing'`)
  const types: readonly string[] = DOC_TYPES[source]
  if (typeof item.doc_type !== 'string' || !types.includes(item.doc_type)) {
    throw new HttpError(400, `${at}.doc_type must be one of ${types.join(', ')} when source is '${source}'`)
  }
  if (typeof item.external_id !== 'string' || !EXTERNAL_ID.test(item.external_id)) {
    throw new HttpError(400, `${at}.external_id must be 1-200 letters, digits or . _ : / @ # + = -`)
  }
  const metadata = item.metadata ?? {}
  if (!isObject(metadata) || JSON.stringify(metadata).includes('\\u0000')) throw new HttpError(400, `${at}.metadata must be a JSON object`)
  return {
    source,
    doc_type: item.doc_type,
    external_id: item.external_id,
    title: text(item.title, `${at}.title`, MAX_TITLE_CHARS),
    content: text(item.content, `${at}.content`, MAX_CONTENT_CHARS),
    metadata,
  }
}

export function parseSearch(body: Record<string, unknown>): SearchInput {
  const source = body.source ?? null
  if (source !== null && source !== 'product' && source !== 'marketing') throw new HttpError(400, "source must be 'product' or 'marketing'")
  const docTypes = body.doc_types ?? null
  const allTypes: readonly string[] = [...DOC_TYPES.product, ...DOC_TYPES.marketing]
  if (docTypes !== null && (!Array.isArray(docTypes) || docTypes.length === 0 || !docTypes.every((t) => allTypes.includes(t)))) {
    throw new HttpError(400, `doc_types must be a non-empty list drawn from ${allTypes.join(', ')}`)
  }
  return {
    query: text(body.query, 'query', MAX_QUERY_CHARS),
    source,
    doc_types: docTypes,
    match_count: intInRange(body.match_count, 'match_count', 1, 50, 10),
  }
}

export function intInRange(value: unknown, name: string, min: number, max: number, fallback: number): number {
  if (value === undefined || value === null) return fallback
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new HttpError(400, `${name} must be a whole number from ${min} to ${max}`)
  }
  return value
}

function text(value: unknown, name: string, max: number): string {
  if (typeof value !== 'string' || value.trim() === '') throw new HttpError(400, `${name} must be non-empty text`)
  if (value.length > max) throw new HttpError(400, `${name} is longer than ${max} characters; split it into smaller documents`)
  if (value.includes('\u0000')) throw new HttpError(400, `${name} contains a null character`)
  return value
}

// Same fingerprint as the generated content_hash column: md5(title || E'\n' || content) over UTF-8.
export async function contentHash(title: string, content: string): Promise<string> {
  return encodeHex(await crypto.subtle.digest('MD5', new TextEncoder().encode(`${title}\n${content}`)))
}
