// Files on records, as the caller: fetch or decode the bytes, check them against the field, store them, then create a record or replace one's file; and signed links to open them.
import type { SupabaseClient } from '@supabase/supabase-js'
import { ToolError } from './errors.ts'
import { downloadFile } from './fetch-url.ts'
import { decodeBase64, fileNameFor, fileProblem, formatBytes, imageSize, isFileRef, MAX_INLINE_BYTES, sniffType, storagePath, titleFromFileName, type FileRef } from './file-bytes.ts'
import { getRecord, type MarketingRecord } from './records.ts'
import { describeSection, fileFieldsOf, sectionByKey, type RegistryField, type RegistrySection } from './registry.ts'
import { checkValues, titleProblem, UUID } from './values.ts'
import type { Project } from './workspace.ts'
import { BUCKET, createRecords, removeFiles, updateRecord } from './writes.ts'

/** How long a file link works. */
export const LINK_TTL_SECONDS = 3600

const storageFailure = (error: { message: string }, doing: string) =>
  new ToolError(
    /row-level security|unauthori[sz]ed|403/i.test(error.message)
      ? `Storage refused to ${doing}: the signed-in account may not do this in this project.`
      : /not found/i.test(error.message)
        ? 'The stored file is missing; upload it again with marketing_upload_file.'
        : `Storage could not ${doing}: ${error.message}`,
  )

/** The file field meant: the one named, else the section's gallery field, else its only file field. */
export function fileFieldOf(section: RegistrySection, name?: string): RegistryField {
  const fields = fileFieldsOf(section)
  if (!fields.length) throw new ToolError(`${section.plural} have no file field.`)
  const names = fields.map((f) => f.name).join(' or ')
  const field = name ? fields.find((f) => f.name === name) : (fields.find((f) => f.name === section.gallery?.field) ?? (fields.length === 1 ? fields[0] : undefined))
  if (field) return field
  throw new ToolError(name ? `'${name}' is not a file field of ${section.plural}; use ${names}.` : `${section.plural} have several file fields; pass field: ${names}.`)
}

export type UploadRequest = {
  section: string
  field?: string
  url?: string
  contentBase64?: string
  fileName?: string
  recordId?: string
  title?: string
  values: Record<string, unknown>
  lastSeenUpdatedAt?: string
}

export type Uploaded = { record: MarketingRecord; file: FileRef; replaced: FileRef | null }

// The bytes and a suggested name, from exactly one of a link or inline base64.
async function bytesFrom(request: UploadRequest, maxBytes: number): Promise<{ bytes: Uint8Array; name: string | undefined }> {
  const sources = [request.url, request.contentBase64].filter((v) => v !== undefined && v.trim() !== '')
  if (sources.length !== 1) throw new ToolError(`Pass exactly one of url (a public https link) or content_base64 (a small file, up to ${formatBytes(MAX_INLINE_BYTES)}).`)
  if (request.contentBase64?.trim()) {
    if (!request.fileName?.trim()) throw new ToolError('Pass file_name with content_base64, e.g. "launch-banner.png".')
    return { bytes: decodeBase64(request.contentBase64), name: request.fileName }
  }
  const downloaded = await downloadFile(request.url as string, maxBytes)
  return { bytes: downloaded.bytes, name: request.fileName?.trim() || downloaded.fileName }
}

// True when a saved record points at this stored path, so a failure after saving doesn't delete a file in use.
async function inUse(db: SupabaseClient, project: Project, section: RegistrySection, field: RegistryField, path: string): Promise<boolean> {
  const { count, error } = await db.from(section.table).select('id', { count: 'exact', head: true }).eq('project_id', project.id).eq(`${field.name}->>path`, path)
  return !error && (count ?? 0) > 0
}

/** Stores one file in the project and puts it on a new record, or on `recordId` in place of its current file. */
export async function uploadFile(db: SupabaseClient, project: Project, request: UploadRequest): Promise<Uploaded> {
  const section = sectionByKey(request.section)
  const field = fileFieldOf(section, request.field)
  const recordId = request.recordId?.trim()

  // Everything that doesn't need the file is checked first, so a bad call costs no download or upload.
  const problems: string[] = []
  if (field.name in request.values) problems.push(`${field.name}: leave it out of values; the uploaded file goes there`)
  const titleIssue = request.title === undefined ? null : titleProblem(request.title)
  if (titleIssue) problems.push(titleIssue)
  problems.push(...checkValues(section, request.values, { mode: recordId ? 'update' : 'create' }).problems)
  if (recordId && !UUID.test(recordId)) problems.push(`record_id '${recordId}' is not a record id; ids are uuids from marketing_list_records(section: '${section.key}')`)
  if (!recordId && request.lastSeenUpdatedAt) problems.push('last_seen_updated_at only applies with record_id')
  if (problems.length) throw new ToolError(`Nothing was uploaded. Fix these and call again:\n- ${problems.join('\n- ')}\n\nField guide:\n${describeSection(section)}`)
  const existing = recordId ? await getRecord(db, project, section.key, recordId) : null

  const { bytes, name } = await bytesFrom(request, field.maxBytes ?? 0)
  const type = sniffType(bytes)
  const problem = fileProblem(bytes, type, field.accept ?? [], field.maxBytes ?? 0)
  if (problem || !type) throw new ToolError(`Nothing was uploaded. ${problem}`)
  const fileName = fileNameFor(name, type)
  const file: FileRef = { path: storagePath(project.id, fileName), name: fileName, type, size: bytes.length, ...imageSize(bytes, type) }
  const { error } = await db.storage.from(BUCKET).upload(file.path, bytes, { contentType: type, cacheControl: '3600', upsert: false })
  if (error) throw storageFailure(error, 'store the file')

  try {
    if (existing) {
      const record = await updateRecord(db, project, section.key, existing.id, {
        title: request.title,
        values: request.values,
        addLinks: {},
        removeLinks: {},
        lastSeenUpdatedAt: request.lastSeenUpdatedAt,
        files: { [field.name]: file },
      })
      const previous = existing[field.name]
      return { record, file, replaced: isFileRef(previous) ? previous : null }
    }
    // A new record gets the console's defaults for this kind of file (an asset's type), unless the caller set them.
    const defaults = section.gallery?.field === field.name ? (section.gallery.defaults[type] ?? {}) : {}
    const [record] = await createRecords(db, project, [
      { section: section.key, title: request.title?.trim() || titleFromFileName(fileName), values: { ...defaults, ...request.values }, files: { [field.name]: file } },
    ])
    return { record: record as MarketingRecord, file, replaced: null }
  } catch (failure) {
    if (!(await inUse(db, project, section, field, file.path))) await removeFiles(db, [file.path])
    throw failure
  }
}

export type FileLink = { record: MarketingRecord; file: FileRef; url: string; expiresAt: string }

/** A signed link to a record's file: shown in the browser, or downloaded under its name. */
export async function fileLink(db: SupabaseClient, project: Project, sectionKey: string, id: string, fieldName: string | undefined, download: boolean): Promise<FileLink> {
  const section = sectionByKey(sectionKey)
  const field = fileFieldOf(section, fieldName)
  const record = await getRecord(db, project, section.key, id.trim())
  const file = record[field.name]
  if (!isFileRef(file)) {
    const external = typeof record.link === 'string' && record.link ? ` It links to a file kept elsewhere: ${record.link}` : ''
    throw new ToolError(`${section.singular} "${record.title}" has no ${field.label.toLowerCase()}.${external} Attach one with marketing_upload_file(record_id: '${record.id}').`)
  }
  if (!file.path.startsWith(`${project.id}/`)) throw new ToolError('This file is stored under another project, so no link is made for it.')
  const { data, error } = await db.storage.from(BUCKET).createSignedUrl(file.path, LINK_TTL_SECONDS, download ? { download: file.name } : undefined)
  if (error) throw storageFailure(error, 'make a link')
  return { record, file, url: data.signedUrl, expiresAt: new Date(Date.now() + LINK_TTL_SECONDS * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z') }
}
