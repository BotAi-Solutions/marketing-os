// Unit tests for writing without network calls: batch refs, update rules, and that bad input is refused before anything touches the database.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { SupabaseClient } from '@supabase/supabase-js'
import { formatDashboard, type DashboardData } from '../../src/dashboard.ts'
import { ToolError } from '../../src/errors.ts'
import { ALL_SECTIONS, sectionByKey, sectionsFor, TOOL_SECTIONS } from '../../src/registry.ts'
import { checkValues } from '../../src/values.ts'
import { createRecords, updateRecord } from '../../src/writes.ts'
import type { Project } from '../../src/workspace.ts'

const project: Project = { id: '00000000-0000-4000-8000-000000000001', slug: 'kareernxt', name: 'KareerNXT' }
const ID = '11111111-1111-4111-8111-111111111111'
// A database stand-in that fails the test if any call reaches it.
const untouched = new Proxy({}, { get: () => assert.fail('the database was called') }) as unknown as SupabaseClient

const refusal = async (promise: Promise<unknown>) => {
  try {
    await promise
  } catch (error) {
    assert.ok(error instanceof ToolError, String(error))
    return error.message
  }
  assert.fail('expected a refusal')
}

test('batch refs link records of the same call, per field type', () => {
  const refs = new Map([['camp', 'campaigns'], ['p1', 'pillars']])
  const { valid, problems } = checkValues(sectionByKey('linkedin-posts'), { campaign_id: '@camp', pillars: ['@p1', ID] }, { mode: 'create', refs })
  assert.deepEqual(problems, [])
  assert.deepEqual(valid.refScalars, [{ field: 'campaign_id', ref: 'camp' }])
  assert.deepEqual(valid.refLinks, [{ field: 'pillars', refs: ['p1'] }])
  assert.deepEqual(valid.links, [{ field: 'pillars', ids: [ID] }])
  assert.deepEqual([...(valid.references.get('pillars') ?? [])], [ID])
})

test('a ref must exist in the batch and point at the right section', () => {
  const refs = new Map([['camp', 'campaigns']])
  const { problems } = checkValues(sectionByKey('linkedin-posts'), { hook_id: '@camp', pillars: ['@nope'] }, { mode: 'create', refs })
  assert.match(problems.join('\n'), /hook_id: '@camp' is a Campaign, but this field links to Hooks/)
  assert.match(problems.join('\n'), /pillars: points at '@nope', but no record in this batch has ref 'nope'/)
})

test('a status can be left out on create but not emptied on update', () => {
  const hooks = sectionByKey('hooks')
  assert.deepEqual(checkValues(hooks, { status: null }, { mode: 'create' }).problems, [])
  assert.match(checkValues(hooks, { status: null }, { mode: 'update' }).problems.join(), /status: can't be empty/)
})

test('a bad batch is refused whole, listing every problem, before the database is touched', async () => {
  const message = await refusal(
    createRecords(untouched, project, [
      { ref: 'h', section: 'hooks', title: 'Hook', values: { status: 'Nope' } },
      { ref: 'h', section: 'ideas', title: ' ', values: {} },
      { section: 'linkedin-posts', title: 'Post', values: { hook_id: '@missing', engagement_rate: 2 } },
    ]),
  )
  assert.match(message, /^Nothing was saved/)
  assert.match(message, /Record 1 \(hooks 'Hook'\): status: must be one of/)
  assert.match(message, /Record 2 \(ideas ' '\): ref 'h' is used twice/)
  assert.match(message, /Record 2 \(ideas ' '\): title must not be blank/)
  assert.match(message, /Record 3 .*hook_id: points at '@missing'/)
  assert.match(message, /Record 3 .*engagement_rate: is calculated/)
})

test('batches are capped', async () => {
  const many = Array.from({ length: 51 }, (_, i) => ({ section: 'hooks', title: `h${i}`, values: {} }))
  assert.match(await refusal(createRecords(untouched, project, many)), /At most 50 records per call/)
})

test('updates refuse bad ids, empty changes and misused link edits before the database is touched', async () => {
  const empty = { values: {}, addLinks: {}, removeLinks: {} }
  assert.match(await refusal(updateRecord(untouched, project, 'hooks', 'abc', empty)), /not a record id/)
  assert.match(await refusal(updateRecord(untouched, project, 'hooks', ID, empty)), /Nothing to change/)
  const single = await refusal(updateRecord(untouched, project, 'ideas', ID, { ...empty, addLinks: { hook_id: [ID] } }))
  assert.match(single, /add_links\.hook_id: not a multi-link field of Ideas; set single links through values/)
  const both = await refusal(updateRecord(untouched, project, 'hooks', ID, { ...empty, values: { pillars: [ID] }, removeLinks: { pillars: [ID] } }))
  assert.match(both, /remove_links\.pillars: already replaced through values/)
})

test('prospects are visible only when the token allows them', () => {
  assert.equal(sectionsFor(false), TOOL_SECTIONS)
  assert.equal(sectionsFor(true), ALL_SECTIONS)
  assert.ok(sectionsFor(true).some((s) => s.key === 'prospects'))
})

test('the dashboard counts KPIs, metrics, checklist and statuses by the console rules', () => {
  const visible = sectionsFor(false)
  const statuses = new Map<string, (string | null)[]>(visible.map((s) => [s.key, []]))
  const other = sectionByKey('campaigns').fields.find((f) => f.name === 'status')?.options?.find((o) => o !== 'Active') ?? ''
  statuses.set('campaigns', ['Active', 'Active', other])
  statuses.set('linkedin-posts', ['Drafting', 'Published', 'Idea'])
  statuses.set('blogs', ['Done'])
  statuses.set('hooks', Array(10).fill('Proven'))
  const data: DashboardData = {
    statuses,
    since: '2026-11-10',
    metrics: [
      { impressions: 1000, clicks: 50, leads: 5, spend: 100 },
      { impressions: 1000, clicks: 30, leads: 0, spend: 20 },
    ],
  }
  const text = formatDashboard('kareernxt', visible, data)
  assert.match(text, /- Active campaigns: 2 \(Status is Active\)/)
  assert.match(text, /- Content in pipeline: 2 /)
  assert.match(text, /- Proven hooks: 10 /)
  assert.match(text, /Impressions 2,000 · Clicks 80 · Leads 5 · Spend \$120\.00/)
  assert.match(text, /CTR 4% · Cost per lead \$24\.00/)
  assert.match(text, /- Hooks: 10\/10 ✓/)
  assert.match(text, /- Campaigns: 3\/1 ✓/)
  assert.match(text, new RegExp(`- Campaigns \\(campaigns\\): 3 records: .*2 Active`))
  assert.match(text, new RegExp(`1 ${other}`))
  assert.doesNotMatch(text, /Prospects/)
})
