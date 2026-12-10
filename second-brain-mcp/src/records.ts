// Reading Marketing OS records through Supabase under the caller's row-level security: listings, single records, linked titles, backlinks and counts.
import type { SupabaseClient } from '@supabase/supabase-js'
import { fromDb, ToolError } from './errors.ts'
import { junctionsOf, sectionByKey, statusOf, type RegistryField, type RegistrySection } from './registry.ts'
import { pickOption, UUID } from './values.ts'
import type { Project } from './workspace.ts'

type Raw = Record<string, unknown>
export type MarketingRecord = Raw & { id: string; title: string; created_at: string; updated_at: string }

// Select list embedding each junction's target ids, as the console does.
export const selectFor = (section: RegistrySection) => ['*', ...junctionsOf(section).map((j) => `${j.table}(${j.target})`)].join(', ')

// Folds embedded junction rows into id lists and drops project_id, matching the console's record shape.
export function toRecord(section: RegistrySection, raw: Raw): MarketingRecord {
  const row: Raw = { ...raw }
  for (const j of junctionsOf(section)) {
    row[j.field] = ((row[j.table] as Raw[] | undefined) ?? []).map((link) => link[j.target])
    delete row[j.table]
  }
  delete row.project_id
  return row as MarketingRecord
}

// Confirms every referenced id is a record of the right section in this project, before anything is written.
export async function assertReferencesExist(db: SupabaseClient, project: Project, references: Map<string, Set<string>>) {
  for (const [sectionKey, ids] of references) {
    const target = sectionByKey(sectionKey)
    const wanted = [...ids]
    const { data, error } = await db.from(target.table).select('id').eq('project_id', project.id).in('id', wanted)
    if (error) throw fromDb(error)
    const found = new Set((data as { id: string }[]).map((r) => r.id))
    const missing = wanted.filter((id) => !found.has(id))
    if (missing.length) throw new ToolError(`No ${target.singular} with id ${missing.join(', ')} in ${project.slug}. Use ids from marketing_list_records(section: '${target.key}').`)
  }
}

export type ListOptions = { status?: string; search?: string; limit: number; offset?: number; ids?: string[] }

// Escapes LIKE wildcards so a search for "50%" matches the text literally.
const likePattern = (s: string) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`

export async function listRecords(db: SupabaseClient, project: Project, sectionKey: string, options: ListOptions): Promise<{ total: number; records: MarketingRecord[] }> {
  const section = sectionByKey(sectionKey)
  let query = db.from(section.table).select(selectFor(section), { count: 'exact' }).eq('project_id', project.id)
  if (options.status) {
    const status = statusOf(section)
    const option = pickOption(status?.options, options.status)
    if (!status || !option) throw new ToolError(`${section.plural} have ${status ? `these statuses: ${status.options?.join(', ')}` : 'no status field'}.`)
    query = query.eq(status.name, option)
  }
  if (options.search?.trim()) query = query.ilike('title', likePattern(options.search.trim()))
  if (options.ids) query = query.in('id', options.ids)
  const from = options.offset ?? 0
  // id breaks ties so pages don't repeat or skip records updated in the same instant.
  const { data, error, count } = await query.order('updated_at', { ascending: false }).order('id').range(from, from + options.limit - 1)
  if (error) throw fromDb(error)
  return { total: count ?? 0, records: (data as unknown as Raw[]).map((r) => toRecord(section, r)) }
}

// Titles for every related id in these records, so listings can show names instead of bare uuids.
export async function relatedTitles(db: SupabaseClient, project: Project, sectionKey: string, records: MarketingRecord[]): Promise<Map<string, string>> {
  const section = sectionByKey(sectionKey)
  const wanted = new Map<string, Set<string>>()
  for (const f of section.fields.filter((x) => x.type === 'relation')) {
    for (const r of records) {
      const v = r[f.name]
      for (const id of Array.isArray(v) ? v : v ? [v] : []) wanted.set(f.section ?? '', (wanted.get(f.section ?? '') ?? new Set()).add(String(id)))
    }
  }
  const titles = new Map<string, string>()
  for (const [key, ids] of wanted) {
    const { data, error } = await db.from(sectionByKey(key).table).select('id, title').eq('project_id', project.id).in('id', [...ids])
    if (error) throw fromDb(error)
    for (const row of data as { id: string; title: string }[]) titles.set(row.id, row.title)
  }
  return titles
}

// One record by id, or an error that says how to find a valid id.
export async function getRecord(db: SupabaseClient, project: Project, sectionKey: string, id: string): Promise<MarketingRecord> {
  const section = sectionByKey(sectionKey)
  if (!UUID.test(id)) throw new ToolError(`'${id}' is not a record id. Ids are uuids from marketing_list_records(section: '${section.key}').`)
  const [record] = (await listRecords(db, project, sectionKey, { ids: [id], limit: 1 })).records
  if (!record) throw new ToolError(`No ${section.singular} with id ${id} in ${project.slug}. Use ids from marketing_list_records(section: '${section.key}').`)
  return record
}

export type Backlink = { section: RegistrySection; field: RegistryField; total: number; records: { id: string; title: string }[] }

const BACKLINK_LIMIT = 25

// Records in other sections whose link fields point at this record (the console's "linked from"), newest first, from the sections this session may see.
export async function backlinks(db: SupabaseClient, project: Project, sectionKey: string, id: string, visible: readonly RegistrySection[]): Promise<Backlink[]> {
  const pointers = visible.flatMap((source) =>
    source.fields.filter((f) => f.type === 'relation' && f.section === sectionKey).map((field) => ({ source, field })),
  )
  const found = await Promise.all(
    pointers.map(async ({ source, field }): Promise<Backlink> => {
      let query
      if (field.many) {
        const j = junctionsOf(source).find((x) => x.field === field.name)
        if (!j) throw new Error(`No junction for ${source.key}.${field.name}`)
        query = db.from(source.table).select(`id, title, ${j.table}!inner(${j.target})`, { count: 'exact' }).eq(`${j.table}.${j.target}`, id)
      } else {
        query = db.from(source.table).select('id, title', { count: 'exact' }).eq(field.name, id)
      }
      const { data, error, count } = await query.eq('project_id', project.id).order('updated_at', { ascending: false }).limit(BACKLINK_LIMIT)
      if (error) throw fromDb(error)
      const records = (data as unknown as { id: string; title: string }[]).map(({ id: rid, title }) => ({ id: rid, title }))
      return { section: source, field, total: count ?? records.length, records }
    }),
  )
  return found.filter((b) => b.total > 0)
}

// Record counts per section for one project, in registry order, for an overview like the console's sidebar.
export async function sectionCounts(db: SupabaseClient, project: Project, sections: readonly RegistrySection[]): Promise<Map<string, number>> {
  const counts = await Promise.all(
    sections.map(async (section) => {
      const { count, error } = await db.from(section.table).select('id', { count: 'exact', head: true }).eq('project_id', project.id)
      if (error) throw fromDb(error)
      return [section.key, count ?? 0] as const
    }),
  )
  return new Map(counts)
}
