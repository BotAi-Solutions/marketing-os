// Gemini embeddings for the Second Brain; without GEMINI_API_KEY the brain runs keyword-only.

export const EMBEDDING_MODEL = 'gemini-embedding-2'
export const EMBEDDING_DIMENSIONS = 768

const ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${EMBEDDING_MODEL}:batchEmbedContents`
const BATCH_SIZE = 25
// Stays under the model's 8,192-token input limit; full text is still stored and keyword-searched.
const MAX_INPUT_CHARS = 20_000

type Fetch = typeof fetch

export function embeddingsEnabled(): boolean {
  return Boolean(Deno.env.get('GEMINI_API_KEY'))
}

// gemini-embedding-2 takes the task as a text prefix instead of task_type (Google's retrieval format).
export function queryInput(query: string): string {
  return `task: search result | query: ${query}`.slice(0, MAX_INPUT_CHARS)
}

export function documentInput(title: string, content: string): string {
  return `title: ${title} | text: ${content}`.slice(0, MAX_INPUT_CHARS)
}

export async function embedQuery(query: string, fetchFn: Fetch = fetch): Promise<number[]> {
  const [vector] = await embedTexts([queryInput(query)], fetchFn)
  return vector
}

export async function embedDocuments(docs: { title: string; content: string }[], fetchFn: Fetch = fetch): Promise<number[][]> {
  return await embedTexts(docs.map((d) => documentInput(d.title, d.content)), fetchFn)
}

// Calls batchEmbedContents in chunks and checks every vector's size, so a bad response never reaches the table.
async function embedTexts(texts: string[], fetchFn: Fetch): Promise<number[][]> {
  const key = Deno.env.get('GEMINI_API_KEY')
  if (!key) throw new Error('GEMINI_API_KEY is not set')
  const vectors: number[][] = []
  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    const chunk = texts.slice(i, i + BATCH_SIZE)
    const res = await fetchFn(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        requests: chunk.map((text) => ({
          model: `models/${EMBEDDING_MODEL}`,
          content: { parts: [{ text }] },
          outputDimensionality: EMBEDDING_DIMENSIONS,
        })),
      }),
      signal: AbortSignal.timeout(20_000),
    })
    const body = await res.json().catch(() => null)
    if (!res.ok) throw new Error(`Gemini returned ${res.status}: ${body?.error?.message ?? res.statusText}`)
    const got: unknown[] = Array.isArray(body?.embeddings) ? body.embeddings.map((e: { values?: unknown }) => e?.values) : []
    if (got.length !== chunk.length) throw new Error(`Gemini returned ${got.length} embeddings for ${chunk.length} texts`)
    for (const values of got) {
      if (!Array.isArray(values) || values.length !== EMBEDDING_DIMENSIONS || !values.every(Number.isFinite)) {
        throw new Error(`Gemini returned a vector that is not ${EMBEDDING_DIMENSIONS} finite numbers`)
      }
      vectors.push(values as number[])
    }
  }
  return vectors
}
