// Second Brain API: search, upsert and embed-missing on brain_documents as the signed-in caller, so RLS keeps every call inside their projects.
import { type SupabaseContext, withSupabase } from 'npm:@supabase/server@1'
import { contentHash, HttpError, intInRange, isObject, parseDocuments, parseSearch } from './documents.ts'
import { EMBEDDING_MODEL, embedDocuments, embeddingsEnabled, embedQuery } from './gemini.ts'

type Db = SupabaseContext['supabase']
type Project = { id: string; slug: string; name: string }
type DbError = { code?: string; message: string }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ROUTES = ['search', 'upsert', 'embed-missing'] as const
const NOT_EMBEDDED = `embedding_model.is.null,embedding_model.neq.${EMBEDDING_MODEL}`

Deno.serve(
  withSupabase({ auth: 'user' }, async (req, ctx) => {
    const route = new URL(req.url).pathname.replace(/\/+$/, '').split('/').pop() ?? ''
    try {
      if (req.method === 'GET' && (route === 'brain' || route === 'status')) {
        return Response.json(await status(ctx.supabase, ctx.userClaims?.email ?? null))
      }
      if (req.method !== 'POST' || !(ROUTES as readonly string[]).includes(route)) {
        throw new HttpError(404, 'Use GET /brain, or POST /brain/search, /brain/upsert or /brain/embed-missing')
      }
      const body = await req.json().catch(() => null)
      if (!isObject(body)) throw new HttpError(400, 'The body must be a JSON object')
      const project = await findProject(ctx.supabase, body.project)
      if (route === 'search') return Response.json(await search(ctx.supabase, project, body))
      if (route === 'upsert') return Response.json(await upsert(ctx.supabase, project, body))
      return Response.json(await embedMissing(ctx.supabase, project, body))
    } catch (err) {
      if (err instanceof HttpError) return Response.json({ error: err.message }, { status: err.status })
      console.error(err)
      return Response.json({ error: 'Unexpected error in the brain function' }, { status: 500 })
    }
  }),
)

// Who is calling, which projects they can use, and whether vectors are on.
async function status(db: Db, email: string | null) {
  const { data, error } = await db.from('projects').select('slug, name').order('slug')
  if (error) throw fromDb(error)
  return { user: email, projects: data, mode: embeddingsEnabled() ? 'hybrid' : 'keyword', embedding_model: embeddingsEnabled() ? EMBEDDING_MODEL : null }
}

// Resolves a slug or id; RLS hides projects the caller is not a member of, so both cases read as "not found".
async function findProject(db: Db, ref: unknown): Promise<Project> {
  if (typeof ref !== 'string' || ref.trim() === '') throw new HttpError(400, "project is required, e.g. 'kareernxt'")
  const query = db.from('projects').select('id, slug, name')
  const { data, error } = await (UUID.test(ref) ? query.eq('id', ref) : query.eq('slug', ref)).maybeSingle()
  if (error) throw fromDb(error)
  if (!data) throw new HttpError(404, `No project '${ref}' for this user. Check the slug, or ask an owner to add you to it.`)
  return data as Project
}

async function search(db: Db, project: Project, body: Record<string, unknown>) {
  const input = parseSearch(body)
  let embedding: number[] | null = null
  let warning: string | undefined
  if (embeddingsEnabled()) {
    try {
      embedding = await embedQuery(input.query)
    } catch (err) {
      console.error(err)
      warning = `Embedding the query failed, so results are keyword-only: ${messageOf(err)}`
    }
  }
  const { data, error } = await db.rpc('hybrid_search_brain', {
    project: project.id,
    query_text: input.query,
    query_embedding: embedding,
    match_count: input.match_count,
    filter_source: input.source,
    filter_doc_types: input.doc_types,
  })
  if (error) throw fromDb(error)
  return { project: project.slug, mode: embedding ? 'hybrid' : 'keyword', results: data, ...(warning && { warning }) }
}

// Re-embeds only new or changed text; rows are written in two groups so the vector-less group never touches stored vectors.
async function upsert(db: Db, project: Project, body: Record<string, unknown>) {
  const docs = parseDocuments(body)
  const rows: Record<string, unknown>[] = docs.map((d) => ({ project_id: project.id, ...d }))
  let warning: string | undefined
  let embedded = 0
  if (embeddingsEnabled()) {
    const stale = await staleIndexes(db, project, docs)
    if (stale.length > 0) {
      try {
        const vectors = await embedDocuments(stale.map((i) => docs[i]))
        stale.forEach((docIndex, k) => Object.assign(rows[docIndex], { embedding: vectors[k], embedding_model: EMBEDDING_MODEL }))
        embedded = stale.length
      } catch (err) {
        console.error(err)
        warning = `Embedding failed, so ${stale.length} document(s) were saved without vectors; call /brain/embed-missing later: ${messageOf(err)}`
      }
    }
  }
  const saved: { id: string; source: string; doc_type: string; external_id: string; embedding_model: string | null }[] = []
  for (const group of [rows.filter((r) => 'embedding' in r), rows.filter((r) => !('embedding' in r))]) {
    if (group.length === 0) continue
    const { data, error } = await db
      .from('brain_documents')
      .upsert(group, { onConflict: 'project_id,source,external_id' })
      .select('id, source, doc_type, external_id, embedding_model')
    if (error) throw fromDb(error)
    saved.push(...data)
  }
  return {
    project: project.slug,
    mode: embeddingsEnabled() ? 'hybrid' : 'keyword',
    saved: saved.length,
    embedded,
    documents: saved.map(({ embedding_model, ...doc }) => ({ ...doc, has_vector: embedding_model !== null })),
    ...(warning && { warning }),
  }
}

// Indexes of documents that are new, changed, or embedded by another model.
async function staleIndexes(db: Db, project: Project, docs: { source: string; external_id: string; title: string; content: string }[]) {
  const current = new Map<string, { content_hash: string; embedding_model: string | null }>()
  const ids = [...new Set(docs.map((d) => d.external_id))]
  for (let i = 0; i < ids.length; i += 50) {
    const { data, error } = await db
      .from('brain_documents')
      .select('source, external_id, content_hash, embedding_model')
      .eq('project_id', project.id)
      .in('external_id', ids.slice(i, i + 50))
    if (error) throw fromDb(error)
    for (const row of data) current.set(`${row.source}:${row.external_id}`, row)
  }
  const hashes = await Promise.all(docs.map((d) => contentHash(d.title, d.content)))
  return docs.flatMap((d, i) => {
    const row = current.get(`${d.source}:${d.external_id}`)
    return row && row.content_hash === hashes[i] && row.embedding_model === EMBEDDING_MODEL ? [] : [i]
  })
}

// Fills vectors for rows saved while keyword-only (or by an older model); call repeatedly until remaining is 0.
async function embedMissing(db: Db, project: Project, body: Record<string, unknown>) {
  if (!embeddingsEnabled()) {
    throw new HttpError(409, 'GEMINI_API_KEY is not set, so the brain is keyword-only. Set the secret, then call embed-missing again.')
  }
  const limit = intInRange(body.limit, 'limit', 1, 100, 25)
  const { data: rows, error } = await db
    .from('brain_documents')
    .select('id, title, content, content_hash')
    .eq('project_id', project.id)
    .or(NOT_EMBEDDED)
    .order('updated_at')
    .limit(limit)
  if (error) throw fromDb(error)
  let embedded = 0
  if (rows.length > 0) {
    const vectors = await embedDocuments(rows).catch((err) => {
      throw new HttpError(502, `Embedding failed: ${messageOf(err)}`)
    })
    for (const [i, row] of rows.entries()) {
      // The content_hash guard skips a row whose text changed while it was being embedded.
      const { data, error: updateError } = await db
        .from('brain_documents')
        .update({ embedding: vectors[i], embedding_model: EMBEDDING_MODEL })
        .eq('id', row.id)
        .eq('content_hash', row.content_hash)
        .select('id')
      if (updateError) throw fromDb(updateError)
      embedded += data.length
    }
  }
  const { count, error: countError } = await db
    .from('brain_documents')
    .select('id', { count: 'exact', head: true })
    .eq('project_id', project.id)
    .or(NOT_EMBEDDED)
  if (countError) throw fromDb(countError)
  return { project: project.slug, embedded, remaining: count ?? 0 }
}

// Maps Postgres errors to client errors where the caller can fix the request.
function fromDb(error: DbError): HttpError {
  if (error.code === '42501') return new HttpError(403, 'Not allowed: you are not a member of this project')
  if (error.code && ['23505', '23514', '22P02', '22001'].includes(error.code)) return new HttpError(400, error.message)
  console.error(error)
  return new HttpError(500, `Database error: ${error.message}`)
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}
