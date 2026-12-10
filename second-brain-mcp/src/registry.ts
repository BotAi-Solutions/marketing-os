// Typed view of the Marketing OS registry snapshot: which sections a session may see, their fields, junction tables and the dashboard rules.
import { DASHBOARD, SECTIONS } from './registry.generated.ts'

export type FieldType = 'text' | 'url' | 'email' | 'date' | 'longtext' | 'number' | 'checkbox' | 'select' | 'multiselect' | 'rating' | 'relation' | 'file' | 'formula'

export type RegistryField = {
  name: string
  label: string
  type: FieldType
  help?: string
  options?: string[]
  section?: string
  many?: boolean
  format?: string
  max?: number
  /** File fields: accepted MIME types and the size limit in bytes. */
  accept?: string[]
  maxBytes?: number
}

export type RegistrySection = {
  key: string
  table: string
  singular: string
  plural: string
  group: string
  description: string
  titleLabel: string
  statusField: string | null
  /** Sections whose records are mostly a file: the file field, and the values a new record gets per file type. */
  gallery?: { field: string; defaults: Record<string, Record<string, unknown>> }
  fields: RegistryField[]
}

export type Junction = { field: string; table: string; source: string; target: string; targetSection: RegistrySection }

/** The console's dashboard rules: checklist targets, KPIs as the statuses they count per section, and the metrics window. */
export type DashboardConfig = {
  checklist: { section: string; target: number }[]
  kpis: { label: string; hint: string; statuses: Record<string, string[]>; countsEmpty: boolean }[]
  metricsWindowDays: number
}

// Prospects hold people's names and contact details, so sessions see them only when the token allows it.
export const HIDDEN_SECTIONS: ReadonlySet<string> = new Set(['prospects'])

export const ALL_SECTIONS: readonly RegistrySection[] = SECTIONS
export const TOOL_SECTIONS: readonly RegistrySection[] = SECTIONS.filter((s) => !HIDDEN_SECTIONS.has(s.key))
export const DASHBOARD_CONFIG: DashboardConfig = DASHBOARD

/** The sections one session may use, in console order. */
export const sectionsFor = (prospects: boolean): readonly RegistrySection[] => (prospects ? ALL_SECTIONS : TOOL_SECTIONS)

export function sectionByKey(key: string): RegistrySection {
  const section = ALL_SECTIONS.find((s) => s.key === key)
  if (!section) throw new Error(`Unknown section '${key}'`)
  return section
}

export const statusOf = (section: RegistrySection) => section.fields.find((f) => f.name === section.statusField) ?? null
export const isManyRelation = (f: RegistryField) => f.type === 'relation' && f.many === true
// Formulas are generated columns and files arrive through marketing_upload_file, so neither takes a value directly.
export const isWritable = (f: RegistryField) => f.type !== 'formula' && f.type !== 'file'
export const fileFieldsOf = (section: RegistrySection) => section.fields.filter((f) => f.type === 'file')

// Short type names for file limits, e.g. "PNG" or "PDF".
export const fileKindLabel = (type: string) => (type === 'image/svg+xml' ? 'SVG' : type === 'image/jpeg' ? 'JPG' : (type.split('/')[1] ?? type).toUpperCase())

// Junction table naming from the console's init migration: <table>_<field>(<table>_id, <target table>_id).
export function junctionsOf(section: RegistrySection): Junction[] {
  return section.fields.filter(isManyRelation).map((f) => {
    const targetSection = sectionByKey(f.section ?? '')
    return { field: f.name, table: `${section.table}_${f.name}`, source: `${section.table}_id`, target: `${targetSection.table}_id`, targetSection }
  })
}

// Plain-text field guide a model can follow to write valid values.
export function describeSection(section: RegistrySection): string {
  const lines = [
    `${section.plural} (section '${section.key}', ${section.group}): ${section.description}`,
    `title: text, required. Shown as "${section.titleLabel}".`,
  ]
  for (const f of section.fields) {
    let kind: string
    switch (f.type) {
      case 'select':
        kind = `one of ${f.options?.map((o) => JSON.stringify(o)).join(', ')}`
        break
      case 'multiselect':
        kind = `list drawn from ${f.options?.map((o) => JSON.stringify(o)).join(', ')}`
        break
      case 'relation': {
        const target = sectionByKey(f.section ?? '')
        kind = f.many ? `list of ${target.singular} ids (section '${target.key}')` : `one ${target.singular} id (section '${target.key}')`
        break
      }
      case 'number':
        kind = f.format === 'currency' ? 'number (amount)' : 'number'
        break
      case 'rating':
        kind = `whole number 1-${f.max ?? 5}`
        break
      case 'date':
        kind = 'date YYYY-MM-DD'
        break
      case 'checkbox':
        kind = 'true or false'
        break
      case 'longtext':
        kind = 'long text'
        break
      case 'formula':
        kind = 'calculated, read-only'
        break
      case 'file':
        kind = `file (${(f.accept ?? []).map(fileKindLabel).join(', ')}, up to ${Math.round((f.maxBytes ?? 0) / 1048576)} MB); attach it with marketing_upload_file, or set null to remove it`
        break
      default:
        kind = f.type
    }
    const status = f.name === section.statusField ? ` Status; defaults to "${f.options?.[0]}".` : ''
    lines.push(`${f.name}: ${kind}.${status}${f.help ? ` ${f.help}` : ''}`)
  }
  return lines.join('\n')
}
