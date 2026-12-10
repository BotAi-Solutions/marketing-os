// Typed view of the Marketing OS registry snapshot: which sections the tools expose, their fields, and their junction tables.
import { SECTIONS } from './registry.generated.ts'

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
  fields: RegistryField[]
}

export type Junction = { field: string; table: string; source: string; target: string; targetSection: RegistrySection }

// Prospects hold people's names and contact details, so AI sessions don't get them by default.
export const HIDDEN_SECTIONS: ReadonlySet<string> = new Set(['prospects'])

export const ALL_SECTIONS: readonly RegistrySection[] = SECTIONS
export const TOOL_SECTIONS: readonly RegistrySection[] = SECTIONS.filter((s) => !HIDDEN_SECTIONS.has(s.key))
export const SECTION_KEYS = TOOL_SECTIONS.map((s) => s.key) as [string, ...string[]]

export function sectionByKey(key: string): RegistrySection {
  const section = ALL_SECTIONS.find((s) => s.key === key)
  if (!section) throw new Error(`Unknown section '${key}'`)
  return section
}

export const statusOf = (section: RegistrySection) => section.fields.find((f) => f.name === section.statusField) ?? null
export const isManyRelation = (f: RegistryField) => f.type === 'relation' && f.many === true
// Formulas are generated columns and files are uploaded in the console, so neither can be written here.
export const isWritable = (f: RegistryField) => f.type !== 'formula' && f.type !== 'file'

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
        kind = 'uploaded file, read-only here (upload in the console)'
        break
      default:
        kind = f.type
    }
    const status = f.name === section.statusField ? ` Status; defaults to "${f.options?.[0]}".` : ''
    lines.push(`${f.name}: ${kind}.${status}${f.help ? ` ${f.help}` : ''}`)
  }
  return lines.join('\n')
}
