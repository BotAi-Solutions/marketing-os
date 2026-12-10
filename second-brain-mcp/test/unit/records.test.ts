// Unit tests for registry-driven value checking: options, types, links, read-only fields and helpful errors.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ToolError } from '../../src/errors.ts'
import { validateTitle, validateValues } from '../../src/values.ts'
import { sectionByKey } from '../../src/registry.ts'

const hooks = sectionByKey('hooks')
const ideas = sectionByKey('ideas')
const posts = sectionByKey('linkedin-posts')
const ID = '0b7f2c0e-8a1d-4c3e-9f00-1234567890ab'

const problemsOf = (fn: () => unknown) => {
  try {
    fn()
  } catch (error) {
    assert.ok(error instanceof ToolError)
    return error.message
  }
  assert.fail('expected a ToolError')
}

test('options match case-insensitively and come back in the registry spelling', () => {
  const status = hooks.fields.find((f) => f.name === 'status')?.options?.[0] ?? ''
  const { scalars } = validateValues(hooks, { status: status.toUpperCase() })
  assert.equal(scalars.status, status)
})

test('a multiselect accepts one string or a list, and drops duplicates', () => {
  const field = hooks.fields.find((f) => f.type === 'multiselect')
  assert.ok(field?.options)
  const [a, b] = field.options
  assert.deepEqual(validateValues(hooks, { [field.name]: a }).scalars[field.name], [a])
  assert.deepEqual(validateValues(hooks, { [field.name]: [a, b, a?.toLowerCase()] }).scalars[field.name], [a, b])
})

test('many-relations become junction links and are listed for existence checks', () => {
  const valid = validateValues(hooks, { pillars: [ID, ID] })
  assert.deepEqual(valid.links, [{ field: 'pillars', ids: [ID] }])
  assert.deepEqual([...(valid.references.get('pillars') ?? [])], [ID])
  assert.equal('pillars' in valid.scalars, false)
})

test('single relations are stored on the row and checked for existence', () => {
  const valid = validateValues(ideas, { hook_id: ID })
  assert.equal(valid.scalars.hook_id, ID)
  assert.deepEqual([...(valid.references.get('hooks') ?? [])], [ID])
})

test('every problem is reported at once, with the field guide', () => {
  const message = problemsOf(() =>
    validateValues(hooks, { status: 'Shipped yesterday', nonsense: 1, title: 'x', pillars: ['not-a-uuid'] }),
  )
  assert.match(message, /status: must be one of/)
  assert.match(message, /nonsense: not a field of Hooks/)
  assert.match(message, /title: pass it as the separate `title` argument/)
  assert.match(message, /pillars: must be a list of record ids/)
  assert.match(message, /Field guide:\nHooks \(section 'hooks'/)
})

test('calculated and file fields are read-only', () => {
  const formula = posts.fields.find((f) => f.type === 'formula')
  assert.ok(formula)
  assert.match(problemsOf(() => validateValues(posts, { [formula.name]: 1 })), /calculated from other fields and read-only/)
  assert.match(problemsOf(() => validateValues(sectionByKey('assets'), { file: { path: 'x' } })), /attach it with marketing_upload_file/)
})

test('dates, numbers, URLs and checkboxes are checked', () => {
  const date = posts.fields.find((f) => f.type === 'date')
  const num = posts.fields.find((f) => f.type === 'number')
  const url = posts.fields.find((f) => f.type === 'url')
  const box = posts.fields.find((f) => f.type === 'checkbox')
  assert.ok(date && num && url && box)
  assert.match(problemsOf(() => validateValues(posts, { [date.name]: '2026-02-30' })), /must be a date/)
  assert.equal(validateValues(posts, { [date.name]: '2026-12-31' }).scalars[date.name], '2026-12-31')
  assert.equal(validateValues(posts, { [num.name]: '42' }).scalars[num.name], 42)
  assert.match(problemsOf(() => validateValues(posts, { [num.name]: 'lots' })), /must be a number/)
  assert.match(problemsOf(() => validateValues(posts, { [url.name]: 'javascript:alert(1)' })), /http\(s\) URL/)
  assert.equal(validateValues(posts, { [box.name]: null }).scalars[box.name], false)
})

test('a cleared status keeps the column default instead of storing null', () => {
  assert.equal('status' in validateValues(hooks, { status: null }).scalars, false)
})

test('titles are trimmed and must not be blank', () => {
  assert.equal(validateTitle('  Hello  '), 'Hello')
  assert.throws(() => validateTitle('   '), ToolError)
})
