// In-memory Repository with one store per project, persisted to localStorage, with small delays so loading states are real.
import type { LookupItem, Project, Repository } from '@/lib/data/repository'
import { buildSeed } from '@/lib/data/seed'
import { buildKareernxtSeed } from '@/lib/data/seedKareernxt'
import { fileRefFor, storagePath } from '@/lib/files'
import {
  computeFormulas,
  defaultValue,
  fileFieldsOf,
  filePathsOf,
  isEditable,
  requireSection,
  sections,
  type FieldValue,
  type Row,
} from '@/lib/schema'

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
  // Uploaded files live in memory as blobs (localStorage is too small), so they are gone after a reload.
  const blobs = new Map<string, Blob>()
  const blobUrls = new Map<string, string>()

  const dropFiles = (projectId: string, paths: string[]) => {
    for (const path of paths) {
      if (!path.startsWith(`${projectId}/`)) continue
      blobs.delete(path)
      const url = blobUrls.get(path)
      if (url) URL.revokeObjectURL(url)
      blobUrls.delete(path)
    }
  }

  const urlFor = (path: string) => {
    const blob = blobs.get(path)
    if (!blob) return null
    if (!blobUrls.has(path)) blobUrls.set(path, URL.createObjectURL(blob))
    return blobUrls.get(path) as string
  }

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
      const section = requireSection(sectionKey)
      const touched = fileFieldsOf(section).filter((f) => f.name in clean)
      const previous = filePathsOf({ ...section, fields: touched }, rows[index])
      const row: Row = { ...rows[index], ...clean, updated_at: timestamp }
      if (!row.title) row.title = 'Untitled'
      rows[index] = row
      persist()
      // Same as the Supabase backend: a replaced or cleared file is deleted once the record no longer points at it.
      const kept = new Set(filePathsOf(section, row))
      dropFiles(projectId, previous.filter((p) => !kept.has(p)))
      return withFormulas(sectionKey, clone(row))
    },

    async remove(projectId, sectionKey, id) {
      await wait()
      const store = projectDb(projectId)
      const rows = rowsOf(projectId, sectionKey)
      const removed = rows.find((r) => r.id === id)
      if (!removed) throw new Error('Record not found. It may have been deleted.')
      store[sectionKey] = rows.filter((r) => r.id !== id)
      dropFiles(projectId, filePathsOf(requireSection(sectionKey), removed))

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

    async uploadFile(projectId, file) {
      await wait()
      projectDb(projectId)
      const path = storagePath(projectId, file.name)
      const ref = await fileRefFor(path, file)
      blobs.set(path, file)
      return ref
    },

    async fileUrls(projectId, paths) {
      const entries = paths.filter((p) => p.startsWith(`${projectId}/`)).map((p) => [p, urlFor(p)] as const)
      return Object.fromEntries(entries.filter((e): e is readonly [string, string] => e[1] !== null))
    },

    async downloadUrl(projectId, file) {
      const url = file.path.startsWith(`${projectId}/`) ? urlFor(file.path) : null
      if (!url) throw new Error('This demo file is no longer in memory. Demo uploads last until the page reloads.')
      return url
    },

    async removeFiles(projectId, paths) {
      dropFiles(projectId, paths)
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
