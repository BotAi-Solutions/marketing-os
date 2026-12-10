// Calls the `brain` Edge Function as the project's bot; the function owns embeddings (and the Gemini key) and runs the hybrid search.
import { FunctionsHttpError, type SupabaseClient } from '@supabase/supabase-js'
import { ToolError } from './errors.ts'

export const DOC_TYPES = {
  product: ['feature_brief', 'roadmap', 'gtm_playbook', 'catalog_summary'],
  marketing: ['campaign', 'pillar_icp', 'hook', 'idea', 'experiment', 'research', 'case_study'],
} as const
export const ALL_DOC_TYPES = [...DOC_TYPES.product, ...DOC_TYPES.marketing] as const
export type Source = keyof typeof DOC_TYPES
export type DocType = (typeof ALL_DOC_TYPES)[number]
// Same rule as the brain function: safe in URLs and PostgREST filters.
export const EXTERNAL_ID = /^[\w.:/@#+=-]{1,200}$/

export type BrainResult = {
  id: string
  source: Source
  doc_type: DocType
  external_id: string
  title: string
  content: string
  metadata: Record<string, unknown>
  updated_at: string
  score: number
}
export type SearchResponse = { project: string; mode: 'hybrid' | 'keyword'; results: BrainResult[]; warning?: string }
export type UpsertResponse = {
  project: string
  mode: 'hybrid' | 'keyword'
  saved: number
  embedded: number
  documents: { id: string; source: Source; doc_type: DocType; external_id: string; has_vector: boolean }[]
  warning?: string
}

export type SearchInput = { query: string; source?: Source; doc_types?: DocType[]; limit: number }
export type UpsertInput = { source: Source; doc_type: DocType; external_id: string; title: string; content: string; metadata?: Record<string, unknown> }

// Posts to /functions/v1/brain/<route> with the bot's token and turns the function's { error } replies into tool errors.
async function callBrain<T>(db: SupabaseClient, route: 'search' | 'upsert', body: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.functions.invoke(`brain/${route}`, { body })
  if (!error) return data as T
  if (error instanceof FunctionsHttpError) {
    const response = error.context as Response
    const payload = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ToolError(payload?.error ?? `The brain function answered ${response.status} to ${route}.`)
  }
  throw new ToolError(`Could not reach the brain function: ${error.message}`)
}

export function searchBrain(db: SupabaseClient, project: string, input: SearchInput): Promise<SearchResponse> {
  return callBrain(db, 'search', {
    project,
    query: input.query,
    source: input.source ?? null,
    doc_types: input.doc_types ?? null,
    match_count: input.limit,
  })
}

export function upsertBrain(db: SupabaseClient, project: string, doc: UpsertInput): Promise<UpsertResponse> {
  const types: readonly string[] = DOC_TYPES[doc.source]
  if (!types.includes(doc.doc_type)) throw new ToolError(`doc_type '${doc.doc_type}' does not belong to source '${doc.source}'. Use one of: ${types.join(', ')}.`)
  return callBrain(db, 'upsert', { project, ...doc, metadata: doc.metadata ?? {} })
}
