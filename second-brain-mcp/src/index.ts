// Local entry point: reads settings, then serves the tools over stdio to one MCP host session (Claude Code, Antigravity…) as the repo's project bots.
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { ConfigError, loadEnvFile, readConfig, type Config } from './config.ts'
import { createServer } from './server.ts'
import { localWorkspace } from './workspace.ts'

loadEnvFile()
let config: Config
try {
  config = readConfig()
} catch (error) {
  // stdout carries the protocol, so problems go to stderr, where MCP hosts show them.
  console.error(error instanceof ConfigError ? error.message : error)
  process.exit(1)
}

const workspace = localWorkspace(config)
const handle = serveStdio(() => createServer({ workspace, consoleUrl: config.consoleUrl, projectSlugs: config.projects, writes: true, prospects: false }))
console.error(`second-brain-mcp: serving ${config.projects.join(', ')} over stdio`)

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => void handle.close().finally(() => process.exit(0)))
}
