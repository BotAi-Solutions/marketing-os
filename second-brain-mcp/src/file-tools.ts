// File tools: a temporary link to a record's file for every session, and uploading from a link or base64 for sessions allowed to write.
import type { McpServer } from '@modelcontextprotocol/server'
import * as z from 'zod/v4'
import { fileSummary, formatBytes, MAX_INLINE_BYTES, type FileRef } from './file-bytes.ts'
import { formatSaved } from './format.ts'
import { relatedTitles } from './records.ts'
import { fileFieldsOf, sectionByKey, type RegistrySection } from './registry.ts'
import { READ, run } from './tool-kit.ts'
import { fileLink, LINK_TTL_SECONDS, uploadFile } from './uploads.ts'
import type { WriteToolContext } from './write-tools.ts'

type FileToolContext = Omit<WriteToolContext, 'sectionArg'>

const described = (file: FileRef) => `${file.name} (${fileSummary(file)})`

// Sections whose records hold files (Assets), offered as a fixed choice that defaults to the first.
function fileSectionArg(visible: readonly RegistrySection[]) {
  const keys = visible.filter((s) => fileFieldsOf(s).length).map((s) => s.key)
  if (!keys.length) return null
  return z
    .enum(keys as [string, ...string[]])
    .default(keys[0] as string)
    .describe(`Section with files: ${keys.map((k) => `${k} (${sectionByKey(k).plural})`).join(', ')}. Defaults to '${keys[0]}'.`)
}

const fieldArg = z.string().optional().describe('The file field; only needed if the section has more than one.')

export function registerFileLinkTool(server: McpServer, ctx: FileToolContext): void {
  const sectionArg = fileSectionArg(ctx.visible)
  if (!sectionArg) return
  server.registerTool(
    'marketing_get_file_link',
    {
      title: "Link to a record's file",
      description: `Get a temporary link to the file stored on a record, such as an asset's image or PDF deck, to show the user or to look at it. Links last ${LINK_TTL_SECONDS / 3600} hour and anyone holding one can open the file, so share it only with the user. Set download for a link that saves the file under its name.`,
      inputSchema: z.object({
        section: sectionArg,
        id: z.string().describe('The record id (a uuid) from marketing_list_records.'),
        download: z.boolean().default(false).describe('true: the link downloads the file. false (default): it opens in the browser.'),
        field: fieldArg,
        project: ctx.projectArg,
      }),
      annotations: READ,
    },
    (args) =>
      run(async () => {
        const { db, project } = await ctx.workspace.open(args.project)
        const link = await fileLink(db, project, args.section, args.id, args.field, args.download)
        const section = sectionByKey(args.section)
        return [
          `${section.singular} "${link.record.title}" in ${project.slug}: ${described(link.file)}`,
          `Link to ${args.download ? 'download' : 'open'} it, valid until ${link.expiresAt}:`,
          link.url,
          'Anyone with this link can open the file until then, so give it only to the user. Call this tool again for a fresh link.',
        ].join('\n')
      }),
  )
}

export function registerUploadTool(server: McpServer, ctx: FileToolContext): void {
  const sectionArg = fileSectionArg(ctx.visible)
  if (!sectionArg) return
  server.registerTool(
    'marketing_upload_file',
    {
      title: 'Upload a file to Marketing OS',
      description: `Store an image or PDF (JPG, PNG, WebP, GIF, SVG or PDF, up to 20 MB) in a project's private files and put it on a record. Without record_id it creates a new record, such as an asset, titled after the file unless you give a title; with record_id it replaces that record's file and the old one is deleted. Give the file as url (a public https link, the usual way) or, for files up to ${formatBytes(MAX_INLINE_BYTES)} you made yourself, as content_base64 with file_name. The type is read from the file's content, not its name. Fields such as source, ai_tool, usage_rights or tags can be set in the same call.`,
      inputSchema: z.object({
        url: z.string().optional().describe('Public https link to the file. Redirects are followed; links that need a sign-in fail.'),
        content_base64: z.string().optional().describe(`The file's bytes as base64 (a data: URL works too), up to ${formatBytes(MAX_INLINE_BYTES)}. Use url for anything bigger.`),
        file_name: z.string().max(200).optional().describe('Name with extension, e.g. "launch-banner.png". Needed with content_base64; with url it defaults to the name in the link.'),
        record_id: z.string().optional().describe("Put the file on this existing record, replacing its current file. Leave out to create a new record."),
        section: sectionArg,
        title: z.string().min(1).max(500).optional().describe('Title of the new record (defaults to the file name), or a new title for record_id.'),
        values: z
          .record(z.string(), z.unknown())
          .default({})
          .describe('Other fields to set, by name from marketing_describe_section, e.g. {"source": "AI-generated", "ai_tool": "Flux", "usage_rights": "Public OK", "campaigns": ["<campaign id>"]}. A new asset gets its asset_type from the kind of file unless you set it.'),
        last_seen_updated_at: z.string().optional().describe("With record_id: the record's updated_at from marketing_get_record, so a newer edit isn't overwritten."),
        field: fieldArg,
        project: ctx.projectArg,
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    },
    (args) =>
      run(async () => {
        const { db, project } = await ctx.workspace.open(args.project)
        const { record, file, replaced } = await uploadFile(db, project, {
          section: args.section,
          field: args.field,
          url: args.url,
          contentBase64: args.content_base64,
          fileName: args.file_name,
          recordId: args.record_id,
          title: args.title,
          values: args.values,
          lastSeenUpdatedAt: args.last_seen_updated_at?.trim() || undefined,
        })
        const section = sectionByKey(args.section)
        const titles = await relatedTitles(db, project, args.section, [record])
        const head = args.record_id
          ? `Uploaded ${described(file)} to ${project.slug} and put it on this ${section.singular}${replaced ? `, replacing ${replaced.name}` : ''}:`
          : `Uploaded ${described(file)} to ${project.slug} as a new ${section.singular}:`
        return `${head}\n${formatSaved(section, record, titles, ctx.consoleUrl)}`
      }),
  )
}
