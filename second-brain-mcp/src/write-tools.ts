// The tools that change data, registered only for sessions allowed to write: create (one or a linked batch), update, delete, and saving to the Second Brain.
import type { McpServer } from '@modelcontextprotocol/server'
import * as z from 'zod/v4'
import { ALL_DOC_TYPES, EXTERNAL_ID, upsertBrain } from './brain.ts'
import { formatSaved } from './format.ts'
import { relatedTitles, type MarketingRecord } from './records.ts'
import { sectionByKey, type RegistrySection } from './registry.ts'
import { run } from './tool-kit.ts'
import type { Workspace } from './workspace.ts'
import { createRecords, deleteRecord, MAX_BATCH, updateRecord } from './writes.ts'

export type WriteToolContext = {
  workspace: Workspace
  consoleUrl: string | null
  projectArg: z.ZodType<string | undefined>
  sectionArg: z.ZodType<string>
  visible: readonly RegistrySection[]
}

const VALUES_HELP =
  'Field values by field name from marketing_describe_section, e.g. {"status": "Draft", "channel": ["LinkedIn"], "pillars": ["<pillar id>"]}. Options match case-insensitively; links take record ids; null clears a field.'

// Each saved record with its fields and exact updated_at, named by section.
async function describeSaved(workspaceDb: Parameters<typeof relatedTitles>[0], project: Parameters<typeof relatedTitles>[1], records: MarketingRecord[], sections: string[], consoleUrl: string | null) {
  const out: string[] = []
  for (const [i, record] of records.entries()) {
    const key = sections[i] as string
    const section = sectionByKey(key)
    const titles = await relatedTitles(workspaceDb, project, key, [record])
    out.push(`${section.singular} (${key}):\n${formatSaved(section, record, titles, consoleUrl)}`)
  }
  return out.join('\n\n')
}

export function registerWriteTools(server: McpServer, ctx: WriteToolContext): void {
  const { workspace, consoleUrl, projectArg, sectionArg, visible } = ctx

  server.registerTool(
    'marketing_create_record',
    {
      title: 'Create a Marketing OS record',
      description:
        'Create one record in a Marketing OS section: a campaign, pillar or ICP, hook, idea, LinkedIn post, short video, blog, website page, landing page, case study, asset, prompt, experiment, metrics entry or research item. Every value is checked against the section first. Fields left out keep their defaults (status starts at the first stage, such as Draft or Idea). To create several linked records at once, use marketing_create_records.',
      inputSchema: z.object({
        section: sectionArg,
        title: z.string().min(1).max(500).describe("The record's title, e.g. the hook line or the post's working title."),
        values: z.record(z.string(), z.unknown()).default({}).describe(VALUES_HELP),
        project: projectArg,
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    (args) =>
      run(async () => {
        const { db, project } = await workspace.open(args.project)
        const [record] = await createRecords(db, project, [{ section: args.section, title: args.title, values: args.values }])
        return `Created in ${project.slug}:\n${await describeSaved(db, project, [record as MarketingRecord], [args.section], consoleUrl)}`
      }),
  )

  server.registerTool(
    'marketing_create_records',
    {
      title: 'Create several linked Marketing OS records',
      description: `Create up to ${MAX_BATCH} records in one call, across any sections, for example a campaign with its pillars, hooks and posts. Give a record a \`ref\` (like "camp") and other records in the same call can link to it with "@camp" wherever a record id is expected. Everything is checked before anything is saved: if any record has a problem, nothing is saved and every problem is listed. If a save fails midway, the records already made are removed again.`,
      inputSchema: z.object({
        records: z
          .array(
            z.object({
              ref: z.string().optional().describe('Optional name other records in this call use to link here as "@name". Letters, digits, - and _.'),
              section: sectionArg,
              title: z.string().min(1).max(500).describe("The record's title."),
              values: z.record(z.string(), z.unknown()).default({}).describe(`${VALUES_HELP} Link to records of this call with "@ref".`),
            }),
          )
          .min(1)
          .max(MAX_BATCH)
          .describe('The records to create, in any order.'),
        project: projectArg,
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    (args) =>
      run(async () => {
        const { db, project } = await workspace.open(args.project)
        const records = await createRecords(db, project, args.records)
        const saved = await describeSaved(
          db,
          project,
          records,
          args.records.map((r) => r.section),
          consoleUrl,
        )
        return `Created ${records.length} record${records.length === 1 ? '' : 's'} in ${project.slug}:\n\n${saved}`
      }),
  )

  server.registerTool(
    'marketing_update_record',
    {
      title: 'Update a Marketing OS record',
      description:
        "Change an existing record: its title, any fields (including moving the status, e.g. Draft → Review → Published), and its links. Only what you pass changes. A multi-link field passed in values replaces the whole list; add_links and remove_links change single entries. Read the record with marketing_get_record first and pass its updated_at as last_seen_updated_at: if someone changed it since, nothing is saved and you are told to read it again, so their edit isn't overwritten. Calculated fields (rates, cost per lead) update by themselves.",
      inputSchema: z.object({
        section: sectionArg,
        id: z.string().describe('The record id (a uuid).'),
        title: z.string().min(1).max(500).optional().describe('A new title.'),
        values: z.record(z.string(), z.unknown()).default({}).describe(VALUES_HELP),
        add_links: z
          .record(z.string(), z.array(z.string()))
          .default({})
          .describe('Links to add, by multi-link field name, e.g. {"pillars": ["<pillar id>"]}. Existing links stay.'),
        remove_links: z.record(z.string(), z.array(z.string())).default({}).describe('Links to remove, by multi-link field name.'),
        last_seen_updated_at: z.string().optional().describe("The record's updated_at from marketing_get_record, to avoid overwriting a newer edit."),
        project: projectArg,
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    (args) =>
      run(async () => {
        const { db, project } = await workspace.open(args.project)
        const record = await updateRecord(db, project, args.section, args.id.trim(), {
          title: args.title,
          values: args.values,
          addLinks: args.add_links,
          removeLinks: args.remove_links,
          lastSeenUpdatedAt: args.last_seen_updated_at?.trim() || undefined,
        })
        return `Updated in ${project.slug}:\n${await describeSaved(db, project, [record], [args.section], consoleUrl)}`
      }),
  )

  server.registerTool(
    'marketing_delete_record',
    {
      title: 'Delete a Marketing OS record',
      description:
        "Delete one record for good. Only do this when the user asked for it. Pass the record's exact title as confirm_title; if it doesn't match, nothing is deleted. Links from other records to it are cleared (those records stay), and an asset's file is deleted with it. There is no undo.",
      inputSchema: z.object({
        section: sectionArg,
        id: z.string().describe('The record id (a uuid).'),
        confirm_title: z.string().min(1).describe('The exact title of the record being deleted, as a check that it is the right one.'),
        project: projectArg,
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    (args) =>
      run(async () => {
        const { db, project } = await workspace.open(args.project)
        const section = sectionByKey(args.section)
        const { record, unlinked, filesRemoved } = await deleteRecord(db, project, args.section, args.id, args.confirm_title, visible)
        const lines = [`Deleted ${section.singular} "${record.title}" (${record.id}) from ${project.slug}.`]
        for (const b of unlinked) lines.push(`- ${b.total} ${b.total === 1 ? `${b.section.singular} no longer links` : `${b.section.plural} no longer link`} to it through ${b.field.name}.`)
        if (filesRemoved) lines.push(`- Its file${filesRemoved === 1 ? ' was' : 's were'} deleted from storage.`)
        return lines.join('\n')
      }),
  )

  server.registerTool(
    'brain_upsert',
    {
      title: 'Save to the Second Brain',
      description:
        "Save or update one curated document in a project's Second Brain so later sessions and the marketing team can rely on it. A document is identified by source + external_id: saving the same external_id again replaces it. Save durable, reviewed knowledge, such as a feature brief once it ships, a roadmap snapshot or a GTM decision. Don't save drafts, chat summaries, secrets or personal data. Keep one topic per document and reuse stable ids like 'feature:compare-cards' or 'docs/ROADMAP.md'.",
      inputSchema: z.object({
        source: z.enum(['product', 'marketing']).describe("'product' for what the product is and does; 'marketing' for how it is positioned and sold."),
        doc_type: z
          .enum(ALL_DOC_TYPES)
          .describe('product: feature_brief, roadmap, gtm_playbook, catalog_summary. marketing: campaign, pillar_icp, hook, idea, experiment, research, case_study.'),
        external_id: z.string().regex(EXTERNAL_ID).describe("Stable key for this document, e.g. 'feature:compare-cards'. Letters, digits and . _ : / @ # + = - only."),
        title: z.string().min(1).max(500).describe('Short, specific title.'),
        content: z.string().min(1).max(200_000).describe('The full text, in Markdown. Write it so it makes sense on its own.'),
        metadata: z.record(z.string(), z.unknown()).optional().describe('Optional extra facts, e.g. {"repo": "kareernxt-backend", "version": "2.3"}.'),
        project: projectArg,
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    (args) =>
      run(async () => {
        const { db, project } = await workspace.open(args.project)
        const { project: _ignored, ...doc } = args
        const saved = await upsertBrain(db, project.slug, doc)
        const vector = saved.mode === 'hybrid' ? (saved.embedded ? 'with a fresh embedding' : 'unchanged text, embedding kept') : 'keyword-searchable now; embeddings are not switched on yet'
        return [`Saved ${doc.source}/${doc.doc_type} '${doc.external_id}' in ${saved.project} (${vector}).`, saved.warning ? `Note: ${saved.warning}` : ''].filter(Boolean).join('\n')
      }),
  )
}
