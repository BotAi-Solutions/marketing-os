// Supabase-backed Repository: one table per section scoped by project_id, with junction tables folded back into id arrays.
import type { PostgrestError } from '@supabase/supabase-js'
import type { LookupItem, Project, Repository } from '@/lib/data/repository'
import {
  defaultValue,
  isEditable,
  requireSection,
  type FieldDef,
  type FieldValue,
  type RelationField,
  type Row,
  type SectionDef,
} from '@/lib/schema'
import { supabase } from '@/lib/supabase/client'

type Junction = { field: string; table: string; source: string; target: string }

const notFound = () => new Error('Record not found. It may have been deleted.')

// Turns PostgREST errors into messages the UI can show in a toast.
function fail(error: PostgrestError): never {
  if (error.code === '42501') throw new Error("You're not a member of this project. Ask an admin for access.")
  if (error.code === '23514') throw new Error('One of the values is not an allowed option for its field.')
  if (error.code === '23503') throw new Error('A linked record belongs to another project or no longer exists.')
  throw new Error(error.message)
}

const isManyRelation = (f: FieldDef): f is RelationField => f.type === 'relation' && f.many

// Junction table and column names per many-relation, matching the init migration's naming.
function junctionsOf(section: SectionDef): Junction[] {
  return section.fields.filter(isManyRelation).map((f) => ({
    field: f.name,
    table: `${section.table}_${f.name}`,
    source: `${section.table}_id`,
    target: `${requireSection(f.section).table}_id`,
  }))
}

// Select list that embeds each junction's target ids alongside the row in one request.
const selectFor = (section: SectionDef) => ['*', ...junctionsOf(section).map((j) => `${j.table}(${j.target})`)].join(', ')

// Flattens embedded junction rows into string[] fields and drops project_id, so rows keep the mock's shape.
function toRow(section: SectionDef, raw: Record<string, unknown>): Row {
  const row: Record<string, unknown> = { ...raw }
  for (const j of junctionsOf(section)) {
    const links = (row[j.table] as Record<string, string>[] | undefined) ?? []
    row[j.field] = links.map((link) => link[j.target])
    delete row[j.table]
  }
  delete row.project_id
  return row as Row
}

// Writable scalar columns only: formulas are generated and many-relations live in junction tables.
function scalarsOf(section: SectionDef, values: Partial<Row>): Record<string, FieldValue> {
  const out: Record<string, FieldValue> = {}
  if ('title' in values) out.title = typeof values.title === 'string' && values.title.trim() ? values.title.trim() : 'Untitled'
  for (const field of section.fields) {
    if (!isEditable(field) || isManyRelation(field) || !(field.name in values)) continue
    // Checkbox and multiselect columns are not null, so a cleared value falls back to false / [].
    const fallback = field.type === 'checkbox' || field.type === 'multiselect' ? defaultValue(field) : null
    out[field.name] = values[field.name] ?? fallback
  }
  return out
}

// Replaces each provided many-relation's links: drops removed ids, adds new ones (tagged with the project), leaves the rest.
async function syncLinks(section: SectionDef, projectId: string, id: string, values: Partial<Row>): Promise<void> {
  const jobs = junctionsOf(section)
    .filter((j) => j.field in values)
    .map(async (j) => {
      const ids = [...new Set((values[j.field] as string[] | null | undefined) ?? [])]
      let removal = supabase.from(j.table).delete().eq(j.source, id)
      if (ids.length) removal = removal.not(j.target, 'in', `(${ids.join(',')})`)
      const { error: removeError } = await removal
      if (removeError) fail(removeError)
      if (!ids.length) return
      const links = ids.map((target) => ({ project_id: projectId, [j.source]: id, [j.target]: target }))
      const { error } = await supabase
        .from(j.table)
        .upsert(links, { onConflict: `${j.source},${j.target}`, ignoreDuplicates: true })
      if (error) fail(error)
    })
  await Promise.all(jobs)
}

async function fetchOne(section: SectionDef, projectId: string, id: string): Promise<Row> {
  const { data, error } = await supabase
    .from(section.table)
    .select(selectFor(section))
    .eq('project_id', projectId)
    .eq('id', id)
    .maybeSingle()
  if (error) fail(error)
  if (!data) throw notFound()
  return toRow(section, data as unknown as Record<string, unknown>)
}

export function createSupabaseRepository(): Repository {
  return {
    async listProjects(): Promise<Project[]> {
      // RLS returns only the projects the user is a member of.
      const { data, error } = await supabase.from('projects').select('id, slug, name').order('name')
      if (error) fail(error)
      return data
    },

    async list(projectId, sectionKey) {
      const section = requireSection(sectionKey)
      const { data, error } = await supabase
        .from(section.table)
        .select(selectFor(section))
        .eq('project_id', projectId)
        .order('created_at', { ascending: false })
      if (error) fail(error)
      return (data as unknown as Record<string, unknown>[]).map((raw) => toRow(section, raw))
    },

    async save(projectId, sectionKey, id, values) {
      const section = requireSection(sectionKey)
      const scalars = scalarsOf(section, values)
      let rowId: string

      if (id === null) {
        const { data, error } = await supabase
          .from(section.table)
          .insert({ title: 'Untitled', ...scalars, project_id: projectId })
          .select('id')
          .single()
        if (error) fail(error)
        rowId = (data as { id: string }).id
      } else {
        // Always touch the row so updated_at moves and a missing record is caught, even for link-only edits.
        const { data, error } = await supabase
          .from(section.table)
          .update({ ...scalars, updated_at: new Date().toISOString() })
          .eq('project_id', projectId)
          .eq('id', id)
          .select('id')
        if (error) fail(error)
        if (!data.length) throw notFound()
        rowId = id
      }

      await syncLinks(section, projectId, rowId, values)
      return fetchOne(section, projectId, rowId)
    },

    async remove(projectId, sectionKey, id) {
      const section = requireSection(sectionKey)
      // Foreign keys null single links and cascade junction rows, so only the row itself is deleted.
      const { data, error } = await supabase
        .from(section.table)
        .delete()
        .eq('project_id', projectId)
        .eq('id', id)
        .select('id')
      if (error) fail(error)
      if (!data.length) throw notFound()
    },

    async lookup(projectId, sectionKey): Promise<LookupItem[]> {
      const section = requireSection(sectionKey)
      const { data, error } = await supabase
        .from(section.table)
        .select('id, title')
        .eq('project_id', projectId)
        .order('title')
      if (error) fail(error)
      return data as LookupItem[]
    },
  }
}
