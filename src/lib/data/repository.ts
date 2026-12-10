// Backend-agnostic data contract; every record call is scoped to one project (tenant).
import type { FileRef, Row } from '@/lib/schema'

export type { FileRef, Row }

export type LookupItem = { id: string; title: string }

/** A tenant, such as botai-services or kareernxt: every record belongs to exactly one project. */
export type Project = { id: string; slug: string; name: string }

export interface Repository {
  /** Projects the signed-in user is a member of; an empty list means they have not been approved yet. */
  listProjects(): Promise<Project[]>
  /** All records of a section in one project, with formula fields computed. */
  list(projectId: string, sectionKey: string): Promise<Row[]>
  /** Creates when `id` is null, otherwise merges `values` into the existing record (partial saves); files it no longer references are deleted. */
  save(projectId: string, sectionKey: string, id: string | null, values: Partial<Row>): Promise<Row>
  /** Deletes a record and its files, and clears references to it in other sections. */
  remove(projectId: string, sectionKey: string, id: string): Promise<void>
  /** Lightweight id + title list used by relation pickers and chips. */
  lookup(projectId: string, sectionKey: string): Promise<LookupItem[]>
  /** Uploads into the project's private file storage; the caller stores the returned FileRef on a record. */
  uploadFile(projectId: string, file: File): Promise<FileRef>
  /** Short-lived URLs for showing files, keyed by path; paths outside the project or not found are left out. */
  fileUrls(projectId: string, paths: string[]): Promise<Record<string, string>>
  /** A short-lived URL that downloads the file under its original name. */
  downloadUrl(projectId: string, file: FileRef): Promise<string>
  /** Deletes stored files, e.g. uploads that were replaced or never saved. */
  removeFiles(projectId: string, paths: string[]): Promise<void>
  /** Demo-only: restores seed data. Real backends leave this undefined. */
  resetDemoData?(): Promise<void>
}
