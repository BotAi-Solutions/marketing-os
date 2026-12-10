// Checks values for Marketing OS records against the registry before anything is written: field types, options, link ids and batch refs.
import { ToolError } from './errors.ts'
import { describeSection, isManyRelation, isWritable, sectionByKey, type RegistryField, type RegistrySection } from './registry.ts'

type Raw = Record<string, unknown>

/** Checked values: columns to write, links by id, and links to records created in the same batch. */
export type ValidValues = {
  scalars: Raw
  /** Many-relations whose whole list is given (real ids only). */
  links: { field: string; ids: string[] }[]
  /** Every real id the values point at, per target section, to confirm they exist in the project. */
  references: Map<string, Set<string>>
  /** Single relations that point at a record created earlier in the same batch. */
  refScalars: { field: string; ref: string }[]
  /** Many-relation entries that point at records created in the same batch. */
  refLinks: { field: string; refs: string[] }[]
}

export type ValueOptions = {
  /** 'update' refuses clearing the status; 'create' lets it fall back to the first stage. */
  mode: 'create' | 'update'
  /** Batch refs this item may point at: ref name -> section key. */
  refs?: ReadonlyMap<string, string>
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const REF_NAME = /^[A-Za-z][\w-]{0,40}$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MAX_TITLE = 500
const MAX_TEXT = 2_000
const MAX_LONGTEXT = 100_000

const isRealDate = (s: string) => DATE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s)

// Matches an option ignoring case and surrounding spaces, returning the registry's spelling.
export const pickOption = (options: string[] | undefined, value: unknown) =>
  typeof value === 'string' ? options?.find((o) => o.toLowerCase() === value.trim().toLowerCase()) : undefined

const asList = (value: unknown): unknown[] => (Array.isArray(value) ? value : [value])

const notWritable = (field: RegistryField) =>
  field.type === 'file' ? 'is a file; attach it with marketing_upload_file, or set null to remove it' : 'is calculated from other fields and read-only'

// Checks one non-relation value against its field; returns the value to store or a problem description.
function checkField(field: RegistryField, value: unknown): { ok: unknown } | { problem: string } {
  if (value === null) {
    if (field.type === 'checkbox') return { ok: false }
    if (field.type === 'multiselect') return { ok: [] }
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
    default:
      return { problem: notWritable(field) }
  }
}

/** Splits link values into real record ids and batch refs (`@name`), or says what is wrong with them. */
export function checkLinks(field: RegistryField, value: unknown, refs?: ReadonlyMap<string, string>): { ids: string[]; refs: string[] } | { problem: string } {
  const target = sectionByKey(field.section ?? '')
  const entries = value === null ? [] : field.many ? asList(value) : [value]
  const ids: string[] = []
  const batchRefs: string[] = []
  for (const entry of entries) {
    if (typeof entry === 'string' && UUID.test(entry.trim())) {
      ids.push(entry.trim().toLowerCase())
      continue
    }
    if (typeof entry === 'string' && entry.startsWith('@') && refs) {
      const name = entry.slice(1)
      const section = refs.get(name)
      if (!section) return { problem: `points at '${entry}', but no record in this batch has ref '${name}'` }
      if (section !== target.key) return { problem: `'${entry}' is a ${sectionByKey(section).singular}, but this field links to ${target.plural}` }
      batchRefs.push(name)
      continue
    }
    const shape = field.many ? 'a list of record ids' : 'one record id'
    return { problem: `must be ${shape} (uuid) from section '${target.key}'${refs ? ", or '@ref' of a record in this batch" : ''}` }
  }
  return { ids: [...new Set(ids)], refs: [...new Set(batchRefs)] }
}

const remember = (references: Map<string, Set<string>>, section: string, ids: string[]) => {
  for (const id of ids) references.set(section, (references.get(section) ?? new Set()).add(id))
}

/** Problems with a `values` object, without throwing, so a batch can report every item at once. */
export function checkValues(section: RegistrySection, values: Raw, options: ValueOptions): { valid: ValidValues; problems: string[] } {
  const problems: string[] = []
  const valid: ValidValues = { scalars: {}, links: [], references: new Map(), refScalars: [], refLinks: [] }
  for (const [name, value] of Object.entries(values)) {
    const field = section.fields.find((f) => f.name === name)
    if (!field) {
      problems.push(name === 'title' ? 'title: pass it as the separate `title` argument' : `${name}: not a field of ${section.plural}`)
      continue
    }
    // A file only arrives through marketing_upload_file, so a model can never point a record at a stored object; null removes it.
    if (field.type === 'file' && value === null) {
      valid.scalars[name] = null
      continue
    }
    if (!isWritable(field)) {
      problems.push(`${name}: ${notWritable(field)}`)
      continue
    }
    if (field.type === 'relation') {
      const links = checkLinks(field, value, options.refs)
      if ('problem' in links) {
        problems.push(`${name}: ${links.problem}`)
        continue
      }
      remember(valid.references, field.section ?? '', links.ids)
      if (isManyRelation(field)) {
        valid.links.push({ field: name, ids: links.ids })
        if (links.refs.length) valid.refLinks.push({ field: name, refs: links.refs })
      } else if (links.refs[0]) {
        valid.refScalars.push({ field: name, ref: links.refs[0] })
      } else {
        valid.scalars[name] = links.ids[0] ?? null
      }
      continue
    }
    const result = checkField(field, value)
    if ('problem' in result) {
      problems.push(`${name}: ${result.problem}`)
      continue
    }
    if (field.name === section.statusField && result.ok === null) {
      // On create a missing status means the first stage; on update it can't be emptied.
      if (options.mode === 'update') problems.push(`${name}: can't be empty; use one of ${field.options?.map((o) => JSON.stringify(o)).join(', ')}`)
      continue
    }
    valid.scalars[name] = result.ok
  }
  return { valid, problems }
}

// The same checks, throwing one error that lists every problem with the field guide, so the model can fix them in one go.
export function validateValues(section: RegistrySection, values: Raw, options: ValueOptions = { mode: 'create' }): ValidValues {
  const { valid, problems } = checkValues(section, values, options)
  if (problems.length) throw new ToolError(`Some values don't fit ${section.plural}:\n- ${problems.join('\n- ')}\n\nField guide:\n${describeSection(section)}`)
  return valid
}

/** A title's problem, or null when it can be saved. */
export function titleProblem(title: string): string | null {
  const t = title.trim()
  if (!t) return 'title must not be blank'
  if (t.length > MAX_TITLE) return `title is longer than ${MAX_TITLE} characters`
  return null
}

export function validateTitle(title: string): string {
  const problem = titleProblem(title)
  if (problem) throw new ToolError(problem)
  return title.trim()
}
