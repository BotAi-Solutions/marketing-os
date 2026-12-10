// ChatGPT's search and fetch pair: one query across the Second Brain and the records of every project the caller can open, and any result in full by its id.
import type { SupabaseClient } from '@supabase/supabase-js'
import { searchBrain } from './brain.ts'
import { ToolError } from './errors.ts'
import { formatFullRecord } from './format.ts'
import { backlinks, getRecord, relatedTitles } from './records.ts'
import { sectionByKey, statusOf, type RegistrySection } from './registry.ts'
import { UUID } from './values.ts'
import type { Membership, Workspace } from './workspace.ts'

export type SearchHit = { id: string; title: string; url: string }
export type FetchedItem = { id: string; title: string; text: string; url: string; metadata: Record<string, string> }

const MAX_RESULTS = 20
const BRAIN_PER_PROJECT = 8
const RECORDS_PER_PROJECT = 12
const ROWS_PER_SECTION = 25
const MAX_WORDS = 8

// Words too common to say anything about what a record is about.
const STOP_WORDS = new Set(
  'a an and are as at be but by can do does for from has have how i if in into is it its me my no not of on or our so that the their them then there these they this to up us was we what when where which who why will with you your about all any been more most should some than very would could also just like only over such'.split(' '),
)

/** The distinctive words of a query, lower-cased, in order, at most eight; letters of any script count. */
export function queryWords(query: string): string[] {
  const words = query.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w.length >= 2 && !STOP_WORDS.has(w))
  return [...new Set(words)].slice(0, MAX_WORDS)
}

/** How well a record matches: a word in the title counts 3, in another text field 1, and the whole query in the title adds 5. */
export function scoreRecord(title: string, otherText: string[], words: string[], phrase: string): number {
  const t = title.toLowerCase()
  const rest = otherText.join('\n').toLowerCase()
  let score = phrase && t.includes(phrase) ? 5 : 0
  for (const w of words) score += t.includes(w) ? 3 : rest.includes(w) ? 1 : 0
  return score
}

// Ids carry where the item lives, so fetch needs nothing else: "brain:<uuid>" or "<section key>:<uuid>".
export const itemId = (kind: string, id: string) => `${kind}:${id}`
export function parseItemId(raw: string): { kind: string; id: string } {
  const match = /^([a-z][a-z-]*):([0-9a-f-]{36})$/i.exec(raw.trim())
  if (!match || !UUID.test(match[2] as string)) throw new ToolError(`'${raw}' is not an id from search. Ids look like "brain:<uuid>" or "hooks:<uuid>".`)
  return { kind: (match[1] as string).toLowerCase(), id: (match[2] as string).toLowerCase() }
}

const textFields = (section: RegistrySection) => section.fields.filter((f) => f.type === 'text' || f.type === 'longtext').map((f) => f.name)
const recordUrl = (consoleUrl: string | null, section: string, id: string) => (consoleUrl ? `${consoleUrl}/${section}/${id}` : '')
// A Second Brain document has no console page, so it is citable only when its metadata names a web address.
const brainUrl = (metadata: Record<string, unknown> | null) => {
  const url = metadata?.url ?? metadata?.source_url
  return typeof url === 'string' && /^https?:\/\/\S+$/.test(url) ? url : ''
}
const label = (base: string, project: Membership, many: boolean) => (many ? `${base}, ${project.name}` : base)

type Ranked = { hit: SearchHit; score: number; updated: string }

// Records of one project whose title or text fields contain any query word, best first.
async function searchRecords(db: SupabaseClient, project: Membership, sections: readonly RegistrySection[], words: string[], phrase: string, many: boolean, consoleUrl: string | null): Promise<SearchHit[]> {
  const found: Ranked[] = []
  await Promise.all(
    sections.map(async (section) => {
      const columns = ['title', ...textFields(section)]
      const status = statusOf(section)
      const { data, error } = await db
        .from(section.table)
        .select(['id', 'updated_at', ...(status ? [status.name] : []), ...columns].join(', '))
        .eq('project_id', project.id)
        .or(words.flatMap((w) => columns.map((c) => `${c}.ilike.%${w}%`)).join(','))
        .order('updated_at', { ascending: false })
        .limit(ROWS_PER_SECTION)
      if (error) throw new ToolError(`Searching ${section.plural} failed: ${error.message}`)
      for (const row of data as unknown as Record<string, unknown>[]) {
        const title = String(row.title ?? '')
        const other = columns.slice(1).map((c) => (typeof row[c] === 'string' ? (row[c] as string) : ''))
        const stage = status && row[status.name] ? `, ${row[status.name]}` : ''
        found.push({
          hit: { id: itemId(section.key, String(row.id)), title: `${title} (${label(`${section.singular}${stage}`, project, many)})`, url: recordUrl(consoleUrl, section.key, String(row.id)) },
          score: scoreRecord(title, other, words, phrase),
          updated: String(row.updated_at ?? ''),
        })
      }
    }),
  )
  return found
    .sort((a, b) => b.score - a.score || b.updated.localeCompare(a.updated))
    .slice(0, RECORDS_PER_PROJECT)
    .map((r) => r.hit)
}

// Interleaves ranked lists so each source keeps its own order and none crowds out the others.
function interleave(lists: SearchHit[][], max: number): SearchHit[] {
  const out: SearchHit[] = []
  const seen = new Set<string>()
  for (let i = 0; out.length < max && lists.some((l) => i < l.length); i++) {
    for (const list of lists) {
      const hit = list[i]
      if (hit && !seen.has(hit.id) && out.length < max) {
        seen.add(hit.id)
        out.push(hit)
      }
    }
  }
  return out
}

/** One query over the Second Brain (by meaning and keywords) and every visible section, in all the caller's projects. */
export async function research(workspace: Workspace, visible: readonly RegistrySection[], consoleUrl: string | null, query: string): Promise<SearchHit[]> {
  const phrase = query.trim().toLowerCase()
  if (!phrase) return []
  const words = queryWords(phrase)
  const projects = await workspace.projects()
  const many = projects.length > 1
  const lists = await Promise.all(
    projects.map(async (project) => {
      const { db } = await workspace.open(project.slug)
      const [brain, records] = await Promise.all([
        searchBrain(db, project.slug, { query: phrase, limit: BRAIN_PER_PROJECT })
          .then((r) =>
            r.results.map((d) => ({ id: itemId('brain', d.id), title: `${d.title} (${label(`Second Brain ${d.doc_type.replaceAll('_', ' ')}`, project, many)})`, url: brainUrl(d.metadata) })),
          )
          // A brain outage still leaves the records searchable.
          .catch((error: unknown) => {
            console.error('mcp search: brain search failed:', (error as Error).message)
            return [] as SearchHit[]
          }),
        words.length ? searchRecords(db, project, visible, words, phrase, many, consoleUrl) : Promise.resolve([] as SearchHit[]),
      ])
      return [brain, records]
    }),
  )
  return interleave(lists.flat(), MAX_RESULTS)
}

// The project a row belongs to, among the caller's own; anything else reads as not found.
async function ownerOf(workspace: Workspace, projectId: unknown): Promise<Membership | null> {
  return (await workspace.projects()).find((p) => p.id === projectId) ?? null
}

/** The full text of one search result: a Second Brain document, or a record with every field, its links and what links to it. */
export async function fetchItem(workspace: Workspace, visible: readonly RegistrySection[], consoleUrl: string | null, raw: string): Promise<FetchedItem> {
  const { kind, id } = parseItemId(raw)
  const projects = await workspace.projects()
  const first = projects[0]
  if (!first) throw new ToolError('This account is not a member of any project yet.')
  const { db } = await workspace.open(first.slug)
  const missing = new ToolError(`Nothing found for '${raw}'. It may have been deleted, or it belongs to a project this account can't open. Search again for current ids.`)

  if (kind === 'brain') {
    const { data, error } = await db.from('brain_documents').select('id, project_id, source, doc_type, external_id, title, content, metadata, updated_at').eq('id', id).maybeSingle()
    if (error) throw new ToolError(`Reading the document failed: ${error.message}`)
    const project = data && (await ownerOf(workspace, data.project_id))
    if (!data || !project) throw missing
    return {
      id: itemId('brain', data.id),
      title: data.title,
      text: data.content,
      url: brainUrl(data.metadata),
      metadata: { kind: 'Second Brain document', project: project.slug, source: data.source, doc_type: data.doc_type, external_id: data.external_id, updated_at: data.updated_at },
    }
  }

  const section = visible.find((s) => s.key === kind)
  if (!section) throw missing
  const { data, error } = await db.from(section.table).select('project_id').eq('id', id).maybeSingle()
  if (error) throw new ToolError(`Reading the record failed: ${error.message}`)
  const project = data && (await ownerOf(workspace, (data as { project_id: string }).project_id))
  if (!project) throw missing
  const record = await getRecord(db, project, section.key, id)
  const [titles, links] = await Promise.all([relatedTitles(db, project, section.key, [record]), backlinks(db, project, section.key, record.id, visible)])
  const status = statusOf(sectionByKey(section.key))
  return {
    id: itemId(section.key, record.id),
    title: `${record.title} (${section.singular})`,
    text: formatFullRecord(section, project.slug, record, titles, links, consoleUrl),
    url: recordUrl(consoleUrl, section.key, record.id),
    metadata: {
      kind: section.singular,
      project: project.slug,
      section: section.key,
      ...(status && typeof record[status.name] === 'string' ? { status: record[status.name] as string } : {}),
      updated_at: record.updated_at,
    },
  }
}
