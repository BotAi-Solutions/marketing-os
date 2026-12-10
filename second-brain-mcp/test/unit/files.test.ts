// Unit tests for files without network calls: type sniffing, image sizes, names, base64 limits, link checks, and upload refusals before any download.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ToolError } from '../../src/errors.ts'
import { checkUrl, isBlockedAddress } from '../../src/fetch-url.ts'
import { decodeBase64, fileNameFor, fileProblem, fileSummary, imageSize, MAX_INLINE_BYTES, sniffType, storagePath, titleFromFileName } from '../../src/file-bytes.ts'
import { describeSection, sectionByKey } from '../../src/registry.ts'
import { fileFieldOf, uploadFile } from '../../src/uploads.ts'
import { checkValues } from '../../src/values.ts'
import type { Project } from '../../src/workspace.ts'

const project: Project = { id: '00000000-0000-4000-8000-000000000001', slug: 'kareernxt', name: 'KareerNXT' }
const untouched = new Proxy({}, { get: () => assert.fail('the database or storage was called') }) as unknown as SupabaseClient
const bytes = (...parts: (number[] | string)[]) => new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? [...Buffer.from(p, 'latin1')] : p)))

// Smallest headers that carry each format's signature and size.
const PNG = bytes([0x89], 'PNG\r\n\x1a\n', [0, 0, 0, 13], 'IHDR', [0, 0, 0x04, 0xb0, 0, 0, 0x03, 0x20], [8, 6, 0, 0, 0])
const GIF = bytes('GIF89a', [0x40, 0x01, 0xf0, 0x00], [0, 0, 0])
const JPEG = bytes([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0], [0xff, 0xc0, 0, 17, 8, 0x02, 0x58, 0x03, 0x20, 3], new Array(12).fill(0))
const WEBP_X = bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8X', [10, 0, 0, 0, 0, 0, 0, 0], [0x7f, 0x07, 0x00, 0x37, 0x04, 0x00])
const PDF = bytes('%PDF-1.7\n%âãÏÓ\n')
const SVG = new Uint8Array(Buffer.from('\uFEFF<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>', 'utf8'))

const refusal = async (promise: Promise<unknown>) => {
  try {
    await promise
  } catch (error) {
    assert.ok(error instanceof ToolError, String(error))
    return error.message
  }
  assert.fail('expected a refusal')
}

test('the type comes from the bytes, never the name', () => {
  assert.equal(sniffType(PNG), 'image/png')
  assert.equal(sniffType(GIF), 'image/gif')
  assert.equal(sniffType(JPEG), 'image/jpeg')
  assert.equal(sniffType(WEBP_X), 'image/webp')
  assert.equal(sniffType(PDF), 'application/pdf')
  assert.equal(sniffType(SVG), 'image/svg+xml')
  assert.equal(sniffType(bytes('<!doctype html><html><body><svg></svg></body></html>')), null)
  assert.equal(sniffType(bytes('MZ\x90\x00 an executable')), null)
  assert.equal(sniffType(new Uint8Array()), null)
})

test('image sizes are read from the headers; PDFs and SVGs have none', () => {
  assert.deepEqual(imageSize(PNG, 'image/png'), { width: 1200, height: 800 })
  assert.deepEqual(imageSize(GIF, 'image/gif'), { width: 320, height: 240 })
  assert.deepEqual(imageSize(JPEG, 'image/jpeg'), { width: 800, height: 600 })
  assert.deepEqual(imageSize(WEBP_X, 'image/webp'), { width: 1920, height: 1080 })
  assert.deepEqual(imageSize(PDF, 'application/pdf'), { width: null, height: null })
  assert.deepEqual(imageSize(SVG, 'image/svg+xml'), { width: null, height: null })
  assert.deepEqual(imageSize(bytes([0xff, 0xd8, 0xff]), 'image/jpeg'), { width: null, height: null })
})

test('names keep a matching extension, gain one otherwise, and paths stay in the project folder', () => {
  assert.equal(fileNameFor('Launch banner.PNG', 'image/png'), 'Launch banner.PNG')
  assert.equal(fileNameFor('photo-123', 'image/jpeg'), 'photo-123.jpg')
  assert.equal(fileNameFor('deck.png', 'application/pdf'), 'deck.png.pdf')
  assert.equal(fileNameFor('../../etc/passwd', 'image/png'), '.. .. etc passwd.png')
  assert.equal(fileNameFor(undefined, 'image/svg+xml'), 'file.svg')
  const path = storagePath(project.id, 'Résumé final (v2).pdf')
  assert.match(path, new RegExp(`^${project.id}/[0-9a-f-]{36}/Re-sume-final-v2-.pdf$`))
  assert.equal(titleFromFileName('q3_launch-banner.png'), 'q3 launch banner')
  assert.equal(fileSummary({ type: 'image/png', size: 1_258_291, width: 1200, height: 800 }), 'PNG · 1.2 MB · 1200×800')
})

test('base64 accepts data URLs and refuses junk or anything over the inline limit', () => {
  assert.deepEqual([...decodeBase64(`data:image/png;base64,${Buffer.from(PNG).toString('base64')}`)], [...PNG])
  assert.deepEqual([...decodeBase64(Buffer.from(GIF).toString('base64url'))], [...GIF])
  assert.throws(() => decodeBase64('not base64 at all!'), /not valid base64/)
  assert.throws(() => decodeBase64('A'.repeat(Math.ceil((MAX_INLINE_BYTES * 4) / 3) + 8)), /most that can be sent inline/)
})

test('accepted types and size follow the field', () => {
  const field = fileFieldOf(sectionByKey('assets'))
  assert.equal(field.name, 'file')
  assert.equal(fileProblem(PNG, 'image/png', field.accept ?? [], field.maxBytes ?? 0), null)
  assert.match(fileProblem(bytes('hello'), null, field.accept ?? [], 10) ?? '', /isn't an accepted type. Accepted: JPG, PNG, WEBP, GIF, SVG, PDF/)
  assert.match(fileProblem(PNG, 'image/png', field.accept ?? [], 10) ?? '', /the limit is 10 B/)
  assert.throws(() => fileFieldOf(sectionByKey('hooks')), /Hooks have no file field/)
})

test('links must be public https on the default port', () => {
  assert.equal(checkUrl('https://images.example.com/a.png').hostname, 'images.example.com')
  for (const [url, reason] of [
    ['http://example.com/a.png', /Only https/],
    ['https://example.com:8443/a.png', /other ports/],
    ['https://user:pass@example.com/a.png', /user name or password/],
    ['https://127.0.0.1/a.png', /private or reserved/],
    ['https://169.254.169.254/latest/meta-data', /private or reserved/],
    ['https://[::1]/a.png', /private or reserved/],
    ['https://[::ffff:10.0.0.1]/a.png', /private or reserved/],
    ['https://localhost/a.png', /private host name/],
    ['https://metadata.google.internal/', /private host name/],
    ['not a link', /is not a link/],
  ] as const) assert.throws(() => checkUrl(url), reason, url)
  for (const address of ['10.1.2.3', '172.20.0.1', '192.168.1.1', '100.64.0.1', '0.0.0.0', 'fd00::1', 'fe80::1', '64:ff9b::a00:1']) assert.ok(isBlockedAddress(address), address)
  for (const address of ['8.8.8.8', '104.18.0.1', '2606:4700::1111']) assert.equal(isBlockedAddress(address), false, address)
})

test('values may remove a file with null but never set one', () => {
  const assets = sectionByKey('assets')
  const cleared = checkValues(assets, { file: null }, { mode: 'update' })
  assert.deepEqual(cleared.problems, [])
  assert.deepEqual(cleared.valid.scalars, { file: null })
  const forged = checkValues(assets, { file: { path: 'other-project/x/secret.pdf', name: 'secret.pdf', type: 'application/pdf', size: 1 } }, { mode: 'update' })
  assert.match(forged.problems.join(), /file: is a file; attach it with marketing_upload_file, or set null to remove it/)
  assert.match(describeSection(assets), /file: file \(JPG, PNG, WEBP, GIF, SVG, PDF, up to 20 MB\); attach it with marketing_upload_file/)
})

test('an upload with bad arguments is refused before any download, storage or database call', async () => {
  const base = { section: 'assets', values: {} }
  assert.match(await refusal(uploadFile(untouched, project, { ...base, values: { asset_type: 'Poster' } })), /^Nothing was uploaded.*\n- asset_type: must be one of/s)
  assert.match(await refusal(uploadFile(untouched, project, { ...base, values: { file: null }, url: 'https://example.com/a.png' })), /file: leave it out of values/)
  assert.match(await refusal(uploadFile(untouched, project, { ...base, recordId: 'abc', url: 'https://example.com/a.png' })), /record_id 'abc' is not a record id/)
  assert.match(await refusal(uploadFile(untouched, project, { ...base, lastSeenUpdatedAt: '2026-01-01T00:00:00Z', url: 'https://example.com/a.png' })), /only applies with record_id/)
  assert.match(await refusal(uploadFile(untouched, project, base)), /exactly one of url .* or content_base64/)
  assert.match(await refusal(uploadFile(untouched, project, { ...base, url: 'https://example.com/a.png', contentBase64: 'AAAA' })), /exactly one of/)
  assert.match(await refusal(uploadFile(untouched, project, { ...base, contentBase64: 'AAAA' })), /Pass file_name with content_base64/)
  assert.match(await refusal(uploadFile(untouched, project, { ...base, url: 'https://10.0.0.5/a.png' })), /private or reserved/)
  assert.match(await refusal(uploadFile(untouched, project, { ...base, contentBase64: Buffer.from('plain text').toString('base64'), fileName: 'notes.png' })), /^Nothing was uploaded. The file isn't an accepted type/)
})
