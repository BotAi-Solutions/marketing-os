// Unit tests for the registry snapshot: links resolve, junction names match the database, private sections stay hidden.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clip } from '../../src/format.ts'
import { ALL_SECTIONS, describeSection, junctionsOf, sectionByKey, TOOL_SECTIONS } from '../../src/registry.ts'

test('every relation points at a section in the registry', () => {
  for (const s of ALL_SECTIONS) for (const f of s.fields) if (f.type === 'relation') assert.doesNotThrow(() => sectionByKey(f.section ?? ''), `${s.key}.${f.name}`)
})

test('junction tables follow the init migration naming', () => {
  assert.deepEqual(
    junctionsOf(sectionByKey('hooks')).map(({ table, source, target }) => ({ table, source, target })),
    [{ table: 'hooks_pillars', source: 'hooks_id', target: 'pillars_icps_id' }],
  )
})

test('prospects (personal contact data) are not exposed to AI sessions', () => {
  assert.equal(TOOL_SECTIONS.some((s) => s.key === 'prospects'), false)
  assert.ok(TOOL_SECTIONS.length === ALL_SECTIONS.length - 1)
})

test('the field guide lists options and link targets', () => {
  const guide = describeSection(sectionByKey('ideas'))
  assert.match(guide, /hook_id: one Hook id \(section 'hooks'\)/)
  assert.match(guide, /status: one of "/)
})

test('long text is clipped with a note', () => {
  assert.equal(clip('abcdef', 10), 'abcdef')
  assert.equal(clip('abcdef', 3), 'abc… [3 more characters not shown]')
})
