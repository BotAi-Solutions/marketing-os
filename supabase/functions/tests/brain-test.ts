// Unit tests for the brain function's validation, content fingerprint and Gemini requests; run with `deno test --allow-env supabase/functions/tests/brain-test.ts`.
import { assert, assertEquals, assertRejects, assertStringIncludes, assertThrows } from 'jsr:@std/assert@1'
import { contentHash, HttpError, parseDocuments, parseSearch } from '../brain/documents.ts'
import { documentInput, EMBEDDING_DIMENSIONS, embedDocuments, embedQuery, queryInput } from '../brain/gemini.ts'

const hook = { source: 'marketing' as const, doc_type: 'hook', external_id: 'hooks:1', title: 'Beyond JEE', content: '7 careers in 30 seconds' }

Deno.test('content fingerprint matches Postgres md5(title || E\'\\n\' || content), Unicode and CRLF included', async () => {
  assertEquals(await contentHash('Papa ne bola engineering karo', 'करियर गाइड ✓ — Beyond JEE'), 'd722a697cb16d1b4f1ae3551a8e03f92')
  assertEquals(await contentHash('t', 'line1\r\nline2'), '92c9a76090cbfa9455716c8f0f68168e')
})

Deno.test('one document or a batch is accepted, with metadata defaulting to {}', () => {
  assertEquals(parseDocuments(hook), [{ ...hook, metadata: {} }])
  assertEquals(parseDocuments({ documents: [hook, { ...hook, source: 'product', doc_type: 'roadmap' }] }).length, 2)
})

Deno.test('invalid documents are rejected with a 400 naming the field', () => {
  const cases: [Record<string, unknown>, string][] = [
    [{ ...hook, doc_type: 'roadmap' }, 'document.doc_type'],
    [{ ...hook, source: 'sales' }, 'document.source'],
    [{ ...hook, external_id: 'has space' }, 'document.external_id'],
    [{ ...hook, title: '   ' }, 'document.title'],
    [{ ...hook, content: 'a\u0000b' }, 'null character'],
    [{ ...hook, metadata: [1] }, 'document.metadata'],
    [{ documents: [hook, hook] }, 'appears twice'],
    [{ documents: [] }, 'empty'],
    [{ documents: Array.from({ length: 101 }, (_, i) => ({ ...hook, external_id: `h${i}` })) }, 'at most 100'],
  ]
  for (const [body, expected] of cases) {
    const err = assertThrows(() => parseDocuments(body), HttpError)
    assertEquals(err.status, 400)
    assertStringIncludes(err.message, expected)
  }
})

Deno.test('search input has defaults and bounds', () => {
  assertEquals(parseSearch({ query: 'reels' }), { query: 'reels', source: null, doc_types: null, match_count: 10 })
  assertThrows(() => parseSearch({ query: '' }), HttpError, 'query')
  assertThrows(() => parseSearch({ query: 'x', match_count: 51 }), HttpError, 'match_count')
  assertThrows(() => parseSearch({ query: 'x', doc_types: ['blog'] }), HttpError, 'doc_types')
})

Deno.test('Gemini inputs use the retrieval prefixes gemini-embedding-2 expects', () => {
  assertEquals(queryInput('hinglish reels'), 'task: search result | query: hinglish reels')
  assertEquals(documentInput('Hook', 'Body'), 'title: Hook | text: Body')
  assert(documentInput('t', 'x'.repeat(50_000)).length <= 20_000)
})

// A fake Gemini endpoint that records each request and answers with vectors of the given size.
function fakeGemini(size = EMBEDDING_DIMENSIONS, status = 200) {
  const calls: { url: string; headers: Headers; body: { requests: Record<string, unknown>[] } }[] = []
  const fetchFn = (async (url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string)
    calls.push({ url, headers: new Headers(init.headers), body })
    if (status !== 200) return Response.json({ error: { message: 'API key not valid' } }, { status })
    return Response.json({ embeddings: body.requests.map(() => ({ values: Array.from({ length: size }, () => 0.01) })) })
  }) as typeof fetch
  return { calls, fetchFn }
}

Deno.test('documents are embedded in batches of 25 with 768 dimensions and the key in a header', async () => {
  Deno.env.set('GEMINI_API_KEY', 'test-key-123')
  const { calls, fetchFn } = fakeGemini()
  const docs = Array.from({ length: 60 }, (_, i) => ({ title: `T${i}`, content: `C${i}` }))
  const vectors = await embedDocuments(docs, fetchFn)
  assertEquals(vectors.length, 60)
  assertEquals(calls.map((c) => c.body.requests.length), [25, 25, 10])
  assertStringIncludes(calls[0].url, '/models/gemini-embedding-2:batchEmbedContents')
  assertEquals(calls[0].headers.get('x-goog-api-key'), 'test-key-123')
  assertEquals(calls[0].body.requests[0], {
    model: 'models/gemini-embedding-2',
    content: { parts: [{ text: 'title: T0 | text: C0' }] },
    outputDimensionality: 768,
  })
  assertEquals((await embedQuery('q', fetchFn)).length, 768)
})

Deno.test('a wrong-size vector or an HTTP error is refused, and errors never echo the key', async () => {
  Deno.env.set('GEMINI_API_KEY', 'test-key-123')
  await assertRejects(() => embedQuery('q', fakeGemini(3072).fetchFn), Error, '768 finite numbers')
  const err = await assertRejects(() => embedQuery('q', fakeGemini(768, 400).fetchFn), Error, 'Gemini returned 400')
  assert(!err.message.includes('test-key-123'))
  Deno.env.delete('GEMINI_API_KEY')
  await assertRejects(() => embedQuery('q', fakeGemini().fetchFn), Error, 'GEMINI_API_KEY is not set')
})
