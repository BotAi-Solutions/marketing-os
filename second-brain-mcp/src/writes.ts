// Writing Marketing OS records under the caller's row-level security: batch create with refs between new records, update with conflict checks, and confirmed delete.
import type { SupabaseClient } from '@supabase/supabase-js'
import { fromDb, ToolError } from './errors.ts'
import type { FileRef } from './file-bytes.ts'
import { describeSection, fileFieldsOf, isManyRelation, junctionsOf, sectionByKey, type RegistryField, type RegistrySection } from './registry.ts'
import { assertReferencesExist, backlinks, getRecord, listRecords, type Backlink, type MarketingRecord } from './records.ts'
import { checkLinks, checkValues, REF_NAME, titleProblem, UUID, validateTitle, validateValues, type ValidValues } from './values.ts'
import type { Project } from './workspace.ts'

type Raw = Record<string, unknown>

/** `files` holds uploads made by marketing_upload_file; values never carry a file. */
export type NewRecord = { ref?: string; section: string; title: string; values: Raw; files?: Record<string, FileRef> }

/** Most records one create call may make. */
export const MAX_BATCH = 50
/** Storage bucket for uploaded files, as in the console. */
export const BUCKET = 'assets'

// Runs async jobs a few at a time, so a batch neither waits in line nor floods the API.
async function inParallel<T, R>(items: readonly T[], limit: number, job: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      results[i] = await job(items[i] as T, i)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}

const junctionFor = (section: RegistrySection, field: string) => {
  const j = junctionsOf(section).find((x) => x.field === field)
  if (!j) throw new Error(`No junction for ${section.key}.${field}`)
  return j
}

// Adds links, skipping ones that already exist.
async function addLinks(db: SupabaseClient, project: Project, section: RegistrySection, id: string, field: string, targets: string[]) {
  if (!targets.length) return
  const j = junctionFor(section, field)
  const rows = targets.map((target) => ({ project_id: project.id, [j.source]: id, [j.target]: target }))
  const { error } = await db.from(j.table).upsert(rows, { onConflict: `${j.source},${j.target}`, ignoreDuplicates: true })
  if (error) throw fromDb(error)
}

async function removeLinks(db: SupabaseClient, section: RegistrySection, id: string, field: string, targets: string[] | 'all-but', keep: string[] = []) {
  const j = junctionFor(section, field)
  let query = db.from(j.table).delete().eq(j.source, id)
  if (targets === 'all-but') {
    if (keep.length) query = query.not(j.target, 'in', `(${keep.join(',')})`)
  } else {
    if (!targets.length) return
    query = query.in(j.target, targets)
  }
  const { error } = await query
  if (error) throw fromDb(error)
}

// Storage paths a row's file fields point at, limited to this project's folder.
function filePaths(project: Project, fields: RegistryField[], row: Raw): string[] {
  return fields
    .map((f) => (row[f.name] as { path?: unknown } | null | undefined)?.path)
    .filter((p): p is string => typeof p === 'string' && p.startsWith(`${project.id}/`))
}

/** Removes stored files nothing points at any more; a failure only leaves an orphan, so it is logged, not raised. */
export async function removeFiles(db: SupabaseClient, paths: string[]): Promise<number> {
  if (!paths.length) return 0
  const { error } = await db.storage.from(BUCKET).remove(paths)
  if (error) {
    console.error('mcp: could not remove replaced or deleted files:', error.message)
    return 0
  }
  return paths.length
}

// Reads records back in the order asked for, after a write.
async function readBack(db: SupabaseClient, project: Project, wanted: { section: string; id: string }[]): Promise<MarketingRecord[]> {
  const bySection = new Map<string, string[]>()
  for (const w of wanted) bySection.set(w.section, [...(bySection.get(w.section) ?? []), w.id])
  const found = new Map<string, MarketingRecord>()
  for (const [section, ids] of bySection) {
    const { records } = await listRecords(db, project, section, { ids, limit: ids.length })
    for (const r of records) found.set(r.id, r)
  }
  return wanted.map((w) => {
    const record = found.get(w.id)
    if (!record) throw new ToolError(`The ${sectionByKey(w.section).singular} ${w.id} was saved but could not be read back.`)
    return record
  })
}

/** Creates records, all checked first; `@ref` links may point at others in the same call. If any write fails, the ones already made are removed again. */
export async function createRecords(db: SupabaseClient, project: Project, items: NewRecord[]): Promise<MarketingRecord[]> {
  if (!items.length) throw new ToolError('Give at least one record to create.')
  if (items.length > MAX_BATCH) throw new ToolError(`At most ${MAX_BATCH} records per call; split the rest into another call.`)

  const refs = new Map<string, string>()
  const problems: string[] = []
  const label = (i: number) => (items.length > 1 ? `Record ${i + 1} (${items[i]?.section} '${items[i]?.title}')` : (items[i]?.section ?? ''))
  items.forEach((item, i) => {
    if (item.ref === undefined) return
    if (!REF_NAME.test(item.ref)) problems.push(`${label(i)}: ref must start with a letter and use letters, digits, - or _ (up to 41 characters)`)
    else if (refs.has(item.ref)) problems.push(`${label(i)}: ref '${item.ref}' is used twice`)
    else refs.set(item.ref, item.section)
  })

  const checked: ValidValues[] = []
  const sections = new Set<RegistrySection>()
  items.forEach((item, i) => {
    const section = sectionByKey(item.section)
    const titleIssue = titleProblem(item.title)
    if (titleIssue) problems.push(`${label(i)}: ${titleIssue}`)
    const { valid, problems: valueProblems } = checkValues(section, item.values, { mode: 'create', refs: items.length > 1 ? refs : undefined })
    if (valueProblems.length) sections.add(section)
    problems.push(...valueProblems.map((p) => `${label(i)}: ${p}`))
    checked.push(valid)
  })
  if (problems.length) {
    const guides = [...sections].map(describeSection).join('\n\n')
    throw new ToolError(`Nothing was saved. Fix these and call again:\n- ${problems.join('\n- ')}${guides ? `\n\nField guide:\n${guides}` : ''}`)
  }

  const references = new Map<string, Set<string>>()
  for (const v of checked) for (const [key, ids] of v.references) for (const id of ids) references.set(key, (references.get(key) ?? new Set()).add(id))
  await assertReferencesExist(db, project, references)

  const created: { section: string; id: string }[] = []
  let ids: string[] = []
  try {
    // 1. Rows with their own values; links to records of this batch come after every row exists.
    ids = await inParallel(items, 6, async (item, i) => {
      const section = sectionByKey(item.section)
      const { data, error } = await db
        .from(section.table)
        .insert({ ...checked[i]?.scalars, ...item.files, title: item.title.trim(), project_id: project.id })
        .select('id')
        .single()
      if (error) throw fromDb(error)
      const id = (data as { id: string }).id
      created.push({ section: item.section, id })
      return id
    })
    const idOfRef = new Map(items.flatMap((item, i) => (item.ref ? [[item.ref, ids[i] as string] as const] : [])))

    // 2. Single links to batch records, then every many-link (real ids and batch refs together).
    await inParallel(items, 6, async (item, i) => {
      const section = sectionByKey(item.section)
      const v = checked[i] as ValidValues
      const id = ids[i] as string
      if (v.refScalars.length) {
        const update = Object.fromEntries(v.refScalars.map((r) => [r.field, idOfRef.get(r.ref)]))
        const { error } = await db.from(section.table).update(update).eq('id', id)
        if (error) throw fromDb(error)
      }
      const fields = new Set([...v.links.map((l) => l.field), ...v.refLinks.map((l) => l.field)])
      for (const field of fields) {
        const real = v.links.find((l) => l.field === field)?.ids ?? []
        const fromRefs = (v.refLinks.find((l) => l.field === field)?.refs ?? []).map((r) => idOfRef.get(r) as string)
        await addLinks(db, project, section, id, field, [...new Set([...real, ...fromRefs])])
      }
    })
  } catch (failure) {
    // Undo the half-made batch so a retry doesn't leave duplicates; junction rows go with their records.
    const bySection = new Map<string, string[]>()
    for (const c of created) bySection.set(c.section, [...(bySection.get(c.section) ?? []), c.id])
    for (const [key, sectionIds] of bySection) await db.from(sectionByKey(key).table).delete().in('id', sectionIds)
    throw failure
  }
  return readBack(db, project, items.map((item, i) => ({ section: item.section, id: ids[i] as string })))
}

export type RecordChanges = {
  title?: string
  values: Raw
  addLinks: Record<string, unknown>
  removeLinks: Record<string, unknown>
  /** The updated_at the caller last read; the update is refused if the record changed since. */
  lastSeenUpdatedAt?: string
  /** Uploads to put in file fields; the files they replace are deleted once the update succeeds. */
  files?: Record<string, FileRef>
}

/** Changes the given fields of one record and its links, refusing if someone else changed it since `lastSeenUpdatedAt`. */
export async function updateRecord(db: SupabaseClient, project: Project, sectionKey: string, id: string, changes: RecordChanges): Promise<MarketingRecord> {
  const section = sectionByKey(sectionKey)
  if (!UUID.test(id)) throw new ToolError(`'${id}' is not a record id. Ids are uuids from marketing_list_records(section: '${section.key}').`)
  const title = changes.title === undefined ? undefined : validateTitle(changes.title)
  const valid = validateValues(section, changes.values, { mode: 'update' })

  const problems: string[] = []
  const linkEdits: { field: string; add: string[]; remove: string[] }[] = []
  for (const [kind, edits] of [['add_links', changes.addLinks], ['remove_links', changes.removeLinks]] as const) {
    for (const [name, value] of Object.entries(edits)) {
      const field = section.fields.find((f) => f.name === name)
      if (!field || !isManyRelation(field)) {
        problems.push(`${kind}.${name}: not a multi-link field of ${section.plural}${field?.type === 'relation' ? '; set single links through values' : ''}`)
        continue
      }
      if (valid.links.some((l) => l.field === name)) {
        problems.push(`${kind}.${name}: already replaced through values; use one or the other`)
        continue
      }
      const links = checkLinks(field, value)
      if ('problem' in links) {
        problems.push(`${kind}.${name}: ${links.problem}`)
        continue
      }
      const edit = linkEdits.find((e) => e.field === name) ?? linkEdits[linkEdits.push({ field: name, add: [], remove: [] }) - 1]!
      edit[kind === 'add_links' ? 'add' : 'remove'].push(...links.ids)
      if (kind === 'add_links') for (const linkId of links.ids) valid.references.set(field.section ?? '', (valid.references.get(field.section ?? '') ?? new Set()).add(linkId))
    }
  }
  if (problems.length) throw new ToolError(`Nothing was changed:\n- ${problems.join('\n- ')}\n\nField guide:\n${describeSection(section)}`)
  const files = changes.files ?? {}
  if (title === undefined && !Object.keys(valid.scalars).length && !Object.keys(files).length && !valid.links.length && !linkEdits.length) {
    throw new ToolError('Nothing to change: pass title, values, add_links or remove_links.')
  }
  await assertReferencesExist(db, project, valid.references)

  // Files the changed fields point at now, so the ones replaced or removed can be deleted after the update, as the console does.
  const touchedFiles = fileFieldsOf(section).filter((f) => f.name in valid.scalars || f.name in files)
  let previousPaths: string[] = []
  if (touchedFiles.length) {
    const { data, error } = await db.from(section.table).select(touchedFiles.map((f) => f.name).join(', ')).eq('project_id', project.id).eq('id', id).maybeSingle()
    if (error) throw fromDb(error)
    previousPaths = data ? filePaths(project, touchedFiles, data as unknown as Raw) : []
  }

  // Always touch the row, so updated_at moves and a missing or changed record is caught, even for link-only edits.
  let query = db
    .from(section.table)
    .update({ ...valid.scalars, ...files, ...(title === undefined ? {} : { title }), updated_at: new Date().toISOString() })
    .eq('project_id', project.id)
    .eq('id', id)
  if (changes.lastSeenUpdatedAt) query = query.eq('updated_at', changes.lastSeenUpdatedAt)
  const { data, error } = await query.select('id')
  if (error) throw fromDb(error)
  if (!data.length) {
    const current = await getRecord(db, project, sectionKey, id)
    throw new ToolError(
      `Nothing was changed: this ${section.singular} was edited at ${current.updated_at}, after the version you read (${changes.lastSeenUpdatedAt}). Read it again with marketing_get_record, merge your change into the current text, then update with the new updated_at.`,
    )
  }

  for (const link of valid.links) {
    await removeLinks(db, section, id, link.field, 'all-but', link.ids)
    await addLinks(db, project, section, id, link.field, link.ids)
  }
  for (const edit of linkEdits) {
    await removeLinks(db, section, id, edit.field, edit.remove)
    await addLinks(db, project, section, id, edit.field, edit.add)
  }
  const kept = new Set(Object.values(files).map((f) => f.path))
  await removeFiles(db, previousPaths.filter((p) => !kept.has(p)))
  const [record] = await readBack(db, project, [{ section: sectionKey, id }])
  return record as MarketingRecord
}

// Titles compared the way a person would: case, spacing and curly quotes don't matter.
const sameTitle = (a: string, b: string) => {
  const norm = (s: string) => s.normalize('NFKC').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim().toLowerCase()
  return norm(a) === norm(b)
}

export type Deleted = { record: MarketingRecord; unlinked: Backlink[]; filesRemoved: number }

/** Deletes one record once the caller repeats its title; links to it are cleared and its files removed. */
export async function deleteRecord(db: SupabaseClient, project: Project, sectionKey: string, id: string, confirmTitle: string, visible: readonly RegistrySection[]): Promise<Deleted> {
  const section = sectionByKey(sectionKey)
  const record = await getRecord(db, project, sectionKey, id.trim())
  if (!sameTitle(confirmTitle, record.title)) {
    throw new ToolError(
      `Nothing was deleted: confirm_title doesn't match. This ${section.singular} is titled "${record.title}". Make sure the user wants it deleted, then pass that exact title.`,
    )
  }
  const unlinked = await backlinks(db, project, sectionKey, record.id, visible)
  const fileFields = fileFieldsOf(section)
  // Foreign keys clear single links and cascade junction rows, so only the row itself is deleted; its files go after.
  const { data, error } = await db
    .from(section.table)
    .delete()
    .eq('project_id', project.id)
    .eq('id', record.id)
    .select(['id', ...fileFields.map((f) => f.name)].join(', '))
  if (error) throw fromDb(error)
  if (!data.length) throw new ToolError(`No ${section.singular} with id ${record.id} in ${project.slug}; it may already be deleted.`)
  const filesRemoved = await removeFiles(db, filePaths(project, fileFields, data[0] as unknown as Raw))
  return { record, unlinked, filesRemoved }
}
