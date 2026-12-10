// Marketing OS records through Supabase under the caller's row-level security: registry-checked creation, listings, single records and backlinks.
import type { SupabaseClient } from '@supabase/supabase-js'
import { fromDb, ToolError } from './errors.ts'
import { ALL_SECTIONS, describeSection, HIDDEN_SECTIONS, isManyRelation, isWritable, junctionsOf, sectionByKey, statusOf, type RegistryField, type RegistrySection } from './registry.ts'
import type { Project } from './workspace.ts'

type Raw = Record<string, unknown>
export type MarketingRecord = Raw & { id: string; title: string; created_at: string; updated_at: string }

export type ValidValues = { scalars: Raw; links: { field: string; ids: string[] }[]; references: Map<string, Set<string>> }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DATE = /^\d{4}-\d{2}-\d{2}$/
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MAX_TITLE = 500
const MAX_TEXT = 2_000
const MAX_LONGTEXT = 100_000

const isRealDate = (s: string) => DATE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s)

// Matches an option ignoring case and surrounding spaces, returning the registry's spelling.
const pickOption = (options: string[] | undefined, value: unknown) =>
  typeof value === 'string' ? options?.find((o) => o.toLowerCase() === value.trim().toLowerCase()) : undefined

const asList = (value: unknown): unknown[] => (Array.isArray(value) ? value : [value])

// Checks one value against its field; returns the value to store or a problem description.
function checkField(field: RegistryField, value: unknown): { ok: unknown } | { problem: string } {
  if (value === null) {
    if (field.type === 'checkbox') return { ok: false }
    if (field.type === 'multiselect' || isManyRelation(field)) return { ok: [] }
    return { ok: null }
  }
  switch (field.type) {
    case 'text':
    case 'longtext':
    case 'url':
    case 'email':
    case 'date': {
      if (typeof value !== 'string') return { problem: 'must be text' }
      const s = value.trim()
      if (!s) return { ok: null }
      if (s.length > (field.type === 'longtext' ? MAX_LONGTEXT : MAX_TEXT)) return { problem: 'is too long' }
      if (field.type === 'url' && !/^https?:\/\/\S+$/i.test(s)) return { problem: 'must be an http(s) URL' }
      if (field.type === 'email' && !EMAIL.test(s)) return { problem: 'must be an email address' }
      if (field.type === 'date' && !isRealDate(s)) return { problem: 'must be a date like 2026-12-31' }
      return { ok: field.type === 'longtext' ? value : s }
    }
    case 'number': {
      const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
      if (typeof n !== 'number' || !Number.isFinite(n)) return { problem: 'must be a number' }
      return { ok: n }
    }
    case 'rating': {
      const max = field.max ?? 5
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > max) return { problem: `must be a whole number from 1 to ${max}` }
      return { ok: value }
    }
    case 'checkbox':
      return typeof value === 'boolean' ? { ok: value } : { problem: 'must be true or false' }
    case 'select': {
      const option = pickOption(field.options, value)
      return option ? { ok: option } : { problem: `must be one of ${field.options?.map((o) => JSON.stringify(o)).join(', ')}` }
    }
    case 'multiselect': {
      const picked = asList(value).map((v) => pickOption(field.options, v))
      if (picked.some((p) => !p)) return { problem: `may only contain ${field.options?.map((o) => JSON.stringify(o)).join(', ')}` }
      return { ok: [...new Set(picked)] }
    }
    case 'relation': {
      const ids = field.many ? asList(value) : [value]
      if (!ids.every((id) => typeof id === 'string' && UUID.test(id))) {
        return { problem: `must be ${field.many ? 'a list of record ids' : 'one record id'} (uuid) from section '${field.section}'` }
      }
      return { ok: field.many ? [...new Set(ids as string[])] : ids[0] }
    }
    default:
      return { problem: field.type === 'file' ? 'is a file; upload it in the console' : 'is calculated and read-only' }
  }
}

// Validates a whole `values` object for a new record; collects every problem so the model can fix them in one go.
export function validateValues(section: RegistrySection, values: Raw): ValidValues {
  const problems: string[] = []
  const scalars: Raw = {}
  const links: ValidValues['links'] = []
  const references = new Map<string, Set<string>>()
  for (const [name, value] of Object.entries(values)) {
    const field = section.fields.find((f) => f.name === name)
    if (!field) {
      problems.push(name === 'title' ? 'title: pass it as the separate `title` argument' : `${name}: not a field of ${section.plural}`)
      continue
    }
    if (!isWritable(field)) {
      problems.push(`${name}: ${field.type === 'file' ? 'is a file; upload it in the console' : 'is calculated and read-only'}`)
      continue
    }
    const result = checkField(field, value)
    if ('problem' in result) {
      problems.push(`${name}: ${result.problem}`)
      continue
    }
    // A cleared status falls back to the column default (the first status) rather than storing null.
    if (field.name === section.statusField && result.ok === null) continue
    if (field.type === 'relation') {
      const ids = field.many ? (result.ok as string[]) : result.ok === null ? [] : [result.ok as string]
      const target = field.section ?? ''
      for (const id of ids) references.set(target, (references.get(target) ?? new Set()).add(id))
      if (field.many) {
        links.push({ field: name, ids })
        continue
      }
    }
    scalars[name] = result.ok
  }
  if (problems.length) {
    throw new ToolError(`Some values don't fit ${section.plural}:\n- ${problems.join('\n- ')}\n\nField guide:\n${describeSection(section)}`)
  }
  return { scalars, links, references }
}

export function validateTitle(title: string): string {
  const t = title.trim()
  if (!t) throw new ToolError('title must not be blank')
  if (t.length > MAX_TITLE) throw new ToolError(`title is longer than ${MAX_TITLE} characters`)
  return t
}

// Select list embedding each junction's target ids, as the console does.
const selectFor = (section: RegistrySection) => ['*', ...junctionsOf(section).map((j) => `${j.table}(${j.target})`)].join(', ')

// Folds embedded junction rows into id lists and drops project_id, matching the console's record shape.
function toRecord(section: RegistrySection, raw: Raw): MarketingRecord {
  const row: Raw = { ...raw }
  for (const j of junctionsOf(section)) {
    row[j.field] = ((row[j.table] as Raw[] | undefined) ?? []).map((link) => link[j.target])
    delete row[j.table]
  }
  delete row.project_id
  return row as MarketingRecord
}

// Confirms every referenced id is a record of the right section in this project, before anything is written.
async function assertReferencesExist(db: SupabaseClient, project: Project, references: Map<string, Set<string>>) {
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

export async function createRecord(db: SupabaseClient, project: Project, sectionKey: string, title: string, values: Raw): Promise<MarketingRecord> {
  const section = sectionByKey(sectionKey)
  const cleanTitle = validateTitle(title)
  const valid = validateValues(section, values)
  await assertReferencesExist(db, project, valid.references)

  const { data, error } = await db
    .from(section.table)
    .insert({ ...valid.scalars, title: cleanTitle, project_id: project.id })
    .select('id')
    .single()
  if (error) throw fromDb(error)
  const id = (data as { id: string }).id

  try {
    for (const link of valid.links) {
      if (!link.ids.length) continue
      const j = junctionsOf(section).find((x) => x.field === link.field)
      if (!j) continue
      const { error: linkError } = await db.from(j.table).insert(link.ids.map((target) => ({ project_id: project.id, [j.source]: id, [j.target]: target })))
      if (linkError) throw fromDb(linkError)
    }
  } catch (linkFailure) {
    // Undo the half-made record so a retry doesn't leave a duplicate behind.
    await db.from(section.table).delete().eq('id', id)
    throw linkFailure
  }
  const [created] = await listRecords(db, project, sectionKey, { ids: [id], limit: 1 }).then((r) => r.records)
  if (!created) throw new ToolError('The record was created but could not be read back.')
  return created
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

// Records in other sections whose link fields point at this record (the console's "linked from"), newest first, skipping hidden sections.
export async function backlinks(db: SupabaseClient, project: Project, sectionKey: string, id: string): Promise<Backlink[]> {
  const pointers = ALL_SECTIONS.filter((s) => !HIDDEN_SECTIONS.has(s.key)).flatMap((source) =>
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
