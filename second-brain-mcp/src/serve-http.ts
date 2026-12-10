// Local entry point for the remote face: serves /mcp over HTTP on PORT (default 8787) for MCP clients that sign in with their own Supabase token.
import { ConfigError, loadEnvFile, readSupabaseConfig, type SupabaseConfig } from './config.ts'
import { createHttpApp } from './http.ts'
import { serveNode } from './node-http.ts'

loadEnvFile()
let config: SupabaseConfig
try {
  config = readSupabaseConfig()
} catch (error) {
  console.error(error instanceof ConfigError ? error.message : error)
  process.exit(1)
}

const port = Number(process.env.PORT ?? 8787)
const server = await serveNode(createHttpApp(config), port, process.env.HOST ?? '127.0.0.1')
console.error(`second-brain-mcp: remote face listening on ${server.url}/mcp`)

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => server.close(() => process.exit(0)))
}
