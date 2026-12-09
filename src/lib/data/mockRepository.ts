// In-memory Repository with one store per project, persisted to localStorage, with small delays so loading states are real.
import type { LookupItem, Project, Repository } from '@/lib/data/repository'
import { buildSeed } from '@/lib/data/seed'
import { buildKareernxtSeed } from '@/lib/data/seedKareernxt'
import { computeFormulas, defaultValue, isEditable, requireSection, sections, type FieldValue, type Row } from '@/lib/schema'

type ProjectDb = Record<string, Row[]>
type Db = Record<string, ProjectDb>

const STORAGE_KEY = 'botai-console:db:v2'
const LEGACY_KEY = 'botai-console:db:v1'
const DELAY_MS = 150

// The demo user belongs to both tenants, each with its own sample data (B2B services, B2C EdTech).
const PROJECTS: Project[] = [
  { id: '00000000-0000-4000-8000-00000000b071', slug: 'botai-services', name: 'BotAI Services' },
  { id: '00000000-0000-4000-8000-00000000ca7e', slug: 'kareernxt', name: 'KareerNXT' },
]
const [BOTAI, KAREER] = PROJECTS.map((p) => p.id)

const wait = () => new Promise((resolve) => setTimeout(resolve, DELAY_MS))
const nowIso = () => new Date().toISOString()

const seedDb = (botai: ProjectDb = buildSeed()): Db => ({ [BOTAI]: botai, [KAREER]: buildKareernxtSeed() })

// Loads the persisted db; single-project data saved before tenancy becomes botai-services, anything unreadable reseeds.
function load(): Db {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) return JSON.parse(raw) as Db
    const legacy = localStorage.getItem(LEGACY_KEY)
    if (legacy) return seedDb(JSON.parse(legacy) as ProjectDb)
  } catch {
    // Ignore and reseed.
  }
  return seedDb()
}

// Clone on the way out so callers can never mutate the store by reference.
const clone = <T>(value: T): T => structuredClone(value)

// Adds computed formula values, as Postgres generated columns do.
const withFormulas = (sectionKey: string, row: Row): Row => computeFormulas(requireSection(sectionKey), row)

// Keeps only known, writable columns so stray keys (or formula values) never get stored.
function sanitize(sectionKey: string, values: Partial<Row>): Record<string, FieldValue> {
  const section = requireSection(sectionKey)
  const out: Record<string, FieldValue> = {}
  if (typeof values.title === 'string') out.title = values.title.trim()
  for (const field of section.fields) {
    if (!isEditable(field) || !(field.name in values)) continue
    out[field.name] = values[field.name] ?? null
  }
  return out
}

export function createMockRepository(): Repository {
  let db = load()

  // Writes through to localStorage; failures keep the session working in memory.
  const persist = () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(db))
    } catch {
      // Storage full or blocked.
    }
  }

  // Mirrors RLS: an unknown project id is an access error, never an empty store.
  const projectDb = (projectId: string): ProjectDb => {
    if (!PROJECTS.some((p) => p.id === projectId)) throw new Error("You're not a member of this project. Ask an admin for access.")
    db[projectId] ??= {}
    return db[projectId]
  }

  const rowsOf = (projectId: string, sectionKey: string): Row[] => {
    requireSection(sectionKey)
    const store = projectDb(projectId)
    store[sectionKey] ??= []
    return store[sectionKey]
  }

  return {
    async listProjects() {
      await wait()
      return clone(PROJECTS)
    },

    async list(projectId, sectionKey) {
      await wait()
      return clone(rowsOf(projectId, sectionKey)).map((row) => withFormulas(sectionKey, row))
    },

    async save(projectId, sectionKey, id, values) {
      await wait()
      const rows = rowsOf(projectId, sectionKey)
      const clean = sanitize(sectionKey, values)
      const timestamp = nowIso()

      if (id === null) {
        const defaults = Object.fromEntries(requireSection(sectionKey).fields.filter(isEditable).map((f) => [f.name, defaultValue(f)]))
        const row: Row = {
          ...defaults,
          ...clean,
          id: crypto.randomUUID(),
          title: typeof clean.title === 'string' && clean.title ? clean.title : 'Untitled',
          created_at: timestamp,
          updated_at: timestamp,
        }
        rows.unshift(row)
        persist()
        return withFormulas(sectionKey, clone(row))
      }

      const index = rows.findIndex((r) => r.id === id)
      if (index === -1) throw new Error('Record not found. It may have been deleted.')
      const row: Row = { ...rows[index], ...clean, updated_at: timestamp }
      if (!row.title) row.title = 'Untitled'
      rows[index] = row
      persist()
      return withFormulas(sectionKey, clone(row))
    },

    async remove(projectId, sectionKey, id) {
      await wait()
      const store = projectDb(projectId)
      const rows = rowsOf(projectId, sectionKey)
      if (!rows.some((r) => r.id === id)) throw new Error('Record not found. It may have been deleted.')
      store[sectionKey] = rows.filter((r) => r.id !== id)

      // Mirror FK "on delete set null" and junction-table cascades; links never cross projects, so only this store is touched.
      for (const section of sections) {
        for (const field of section.fields) {
          if (field.type !== 'relation' || field.section !== sectionKey) continue
          for (const row of store[section.key] ?? []) {
            const value = row[field.name]
            if (field.many && Array.isArray(value) && value.includes(id)) row[field.name] = value.filter((v) => v !== id)
            if (!field.many && value === id) row[field.name] = null
          }
        }
      }
      persist()
    },

    async lookup(projectId, sectionKey): Promise<LookupItem[]> {
      await wait()
      return rowsOf(projectId, sectionKey)
        .map((r) => ({ id: r.id, title: r.title }))
        .sort((a, b) => a.title.localeCompare(b.title))
    },

    async resetDemoData() {
      await wait()
      db = seedDb()
      persist()
    },
  }
}
