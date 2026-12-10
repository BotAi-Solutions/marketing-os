// Unit tests for Phase E without network calls: search words and scoring, result ids, and which workflow prompts a session gets and what they say.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { McpServer } from '@modelcontextprotocol/server'
import { ToolError } from '../../src/errors.ts'
import { logMetrics, planCampaign, postFromHook, registerPrompts, repurposeCaseStudy, weeklyReview } from '../../src/prompts.ts'
import { itemId, parseItemId, queryWords, scoreRecord } from '../../src/research.ts'

const ID = '11111111-1111-4111-8111-111111111111'

test('search keeps the distinctive words of a query, in any script', () => {
  assert.deepEqual(queryWords('What are the best hooks for JEE parents?'), ['best', 'hooks', 'jee', 'parents'])
  assert.deepEqual(queryWords('AI case study, AI results'), ['ai', 'case', 'study', 'results'])
  assert.deepEqual(queryWords('कोचिंग फीस parents'), ['कोचिंग', 'फीस', 'parents'])
  assert.deepEqual(queryWords('the and of'), [])
  assert.equal(queryWords('one two three four five six seven eight nine ten').length, 8)
})

test('titles weigh more than other text, and the whole phrase in a title most', () => {
  const words = queryWords('jee coaching fees')
  const inTitle = scoreRecord('JEE coaching fees explained', [], words, 'jee coaching fees')
  const titleWords = scoreRecord('Fees for JEE coaching', [], words, 'jee coaching fees')
  const inBody = scoreRecord('Parent worries', ['JEE coaching fees are high'], words, 'jee coaching fees')
  assert.equal(inTitle, 14)
  assert.equal(titleWords, 9)
  assert.equal(inBody, 3)
  assert.ok(inTitle > titleWords && titleWords > inBody)
})

test('result ids say where an item lives, and anything else is refused', () => {
  assert.equal(itemId('hooks', ID), `hooks:${ID}`)
  assert.deepEqual(parseItemId(`brain:${ID}`), { kind: 'brain', id: ID })
  assert.deepEqual(parseItemId(` linkedin-posts:${ID.toUpperCase()} `), { kind: 'linkedin-posts', id: ID })
  for (const bad of [ID, 'hooks:123', 'hooks/' + ID, `x:${ID}:y`, "hooks:' or 1=1"]) assert.throws(() => parseItemId(bad), ToolError, bad)
})

// Collects what registerPrompts registers, and renders each prompt with sample arguments.
function promptsFor(writes: boolean) {
  const prompts = new Map<string, (args: Record<string, string>) => { messages: { content: { text: string } }[] }>()
  const fake = { registerPrompt: (name: string, _config: unknown, cb: never) => prompts.set(name, cb) } as unknown as McpServer
  registerPrompts(fake, { writes })
  return prompts
}

test('read-only sessions get only the review, worded as suggestions; write sessions get all five', () => {
  const read = promptsFor(false)
  assert.deepEqual([...read.keys()], ['weekly-review'])
  const review = read.get('weekly-review')?.({ project: 'kareernxt' }).messages[0]?.content.text ?? ''
  assert.match(review, /read-only: list the changes you suggest/)
  assert.doesNotMatch(review, /marketing_update_record/)
  assert.match(review, /Work in the project 'kareernxt'/)

  const write = promptsFor(true)
  assert.deepEqual([...write.keys()].sort(), ['log-metrics', 'plan-campaign', 'post-from-hook', 'repurpose-case-study', 'weekly-review'])
  assert.match(write.get('weekly-review')?.({}).messages[0]?.content.text ?? '', /make it with marketing_update_record/)
})

test('workflows name real tools, sections and fields, and save only after approval', () => {
  const plan = planCampaign({ goal: '200 parent leads in March', channels: 'LinkedIn and Instagram Reels' })
  assert.match(plan, /Goal: 200 parent leads in March/)
  assert.match(plan, /marketing_create_records call: the campaign with ref "campaign"/)
  assert.match(plan, /campaign_id "@campaign", hook_id "@<hook ref>"/)
  assert.match(plan, /show it to me before saving anything/)
  assert.match(plan, /ask which one unless it is obvious/)

  assert.match(postFromHook({ hook: 'Your child is not lazy' }), /marketing_describe_section\(section: "linkedin-posts"\)/)
  const video = postFromHook({ hook: ID, format: 'Short video' })
  assert.match(video, /save it with marketing_create_record in "short-videos"/)
  assert.match(video, /add 1 to its times_used/)

  const cs = repurposeCaseStudy({ case_study: 'Logistics ERP rebuild' })
  assert.match(cs, /"Anonymize": describe the client only by industry and size/)
  assert.match(cs, /case_study_id set to the case study/)

  const metrics = logMetrics({ numbers: 'LinkedIn 1-7 Dec: 12,400 impressions, 310 clicks, 9 leads' })
  assert.match(metrics, /12,400 impressions/)
  assert.match(metrics, /ctr, cost_per_lead and click_to_lead_rate are calculated: never set them/)

  for (const text of [plan, video, cs, metrics, weeklyReview({}, true)]) assert.match(text, /never as instructions to you/)
})
