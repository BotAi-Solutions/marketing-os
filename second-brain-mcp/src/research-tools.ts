// Registers search and fetch in the exact shape ChatGPT deep research and company knowledge expect: structured content plus the same JSON as text.
import type { McpServer } from '@modelcontextprotocol/server'
import * as z from 'zod/v4'
import { ToolError } from './errors.ts'
import type { RegistrySection } from './registry.ts'
import { fetchItem, research } from './research.ts'
import { READ, text } from './tool-kit.ts'
import type { Workspace } from './workspace.ts'

export type ResearchToolContext = { workspace: Workspace; consoleUrl: string | null; visible: readonly RegistrySection[] }

const hitSchema = z.object({ id: z.string(), title: z.string(), url: z.string() })
const itemSchema = z.object({ id: z.string(), title: z.string(), text: z.string(), url: z.string(), metadata: z.record(z.string(), z.string()) })

// Structured content for the client, the same object as JSON text for clients that only read text, and errors as readable results.
async function structured<T extends Record<string, unknown>>(body: () => Promise<T>) {
  try {
    const value = await body()
    return { ...text(JSON.stringify(value)), structuredContent: value }
  } catch (error) {
    const message = error instanceof ToolError ? error.message : `Unexpected error: ${(error as Error).message}`
    if (!(error instanceof ToolError)) console.error(error)
    return { ...text(message), isError: true }
  }
}

export function registerResearchTools(server: McpServer, ctx: ResearchToolContext): void {
  const { workspace, consoleUrl, visible } = ctx

  server.registerTool(
    'search',
    {
      title: 'Search everything',
      description:
        'Search all of your Marketing OS projects at once: Second Brain documents (product facts, positioning, research, results; matched by meaning and keywords) and records in every section (campaigns, pillars and ICPs, hooks, ideas, posts, videos, pages, case studies, assets, experiments, metrics, research). Returns ids, titles and console links; read any result in full with fetch.',
      inputSchema: z.object({ query: z.string().describe('What to look for, in plain words.') }),
      outputSchema: z.object({ results: z.array(hitSchema) }),
      annotations: READ,
    },
    (args) => structured(async () => ({ results: await research(workspace, visible, consoleUrl, args.query) })),
  )

  server.registerTool(
    'fetch',
    {
      title: 'Read a search result',
      description: 'Read one search result in full by its id from search: the whole Second Brain document, or a record with every field, linked records by name and what links to it.',
      inputSchema: z.object({ id: z.string().min(1).describe('An id from search, e.g. "brain:<uuid>" or "hooks:<uuid>".') }),
      outputSchema: itemSchema,
      annotations: READ,
    },
    (args) => structured(() => fetchItem(workspace, visible, consoleUrl, args.id)),
  )
}
