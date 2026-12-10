// Reads the server's settings: the Supabase project to talk to and, for local (stdio) use, which projects a repo may use and each project's bot login.
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export type BotLogin = { email: string; password: string }

/** What both faces need: the Supabase project (publishable key only) and the console, for links. */
export type SupabaseConfig = {
  supabaseUrl: string
  publishableKey: string
  /** Optional base URL of the Marketing OS console, used to link records. */
  consoleUrl: string | null
}

/** Local (stdio) settings: the repo's allowed projects and the bot that signs in for each. */
export type Config = SupabaseConfig & {
  /** Allowed project slugs, in order; the first is the default when a tool call names none. */
  projects: [string, ...string[]]
  bots: Record<string, BotLogin>
}

export class ConfigError extends Error {}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

// Loads `.env` next to package.json (or SECOND_BRAIN_ENV_FILE); values already in the environment win.
export function loadEnvFile(env: NodeJS.ProcessEnv = process.env): void {
  const file = env.SECOND_BRAIN_ENV_FILE ?? path.join(ROOT, '.env')
  if (existsSync(file)) process.loadEnvFile(file)
}

// Env name for a project's bot setting, e.g. ('botai-services', 'EMAIL') -> BRAIN_BOT_BOTAI_SERVICES_EMAIL.
export const botEnvName = (slug: string, part: 'EMAIL' | 'PASSWORD') => `BRAIN_BOT_${slug.toUpperCase().replaceAll('-', '_')}_${part}`

// Refuses keys that bypass row-level security, which is what keeps each project's data separate.
function assertPublishable(key: string): void {
  if (key.startsWith('sb_secret_')) throw new ConfigError('SUPABASE_PUBLISHABLE_KEY is a secret key. Use the publishable key so row-level security applies.')
  const [, payload] = key.split('.')
  if (!payload) return
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { role?: string }
    if (claims.role === 'service_role') throw new ConfigError('SUPABASE_PUBLISHABLE_KEY is a service-role key. Use the publishable (anon) key.')
  } catch (error) {
    if (error instanceof ConfigError) throw error
  }
}

// Collects every missing setting so one error lists them all.
function reader(env: NodeJS.ProcessEnv) {
  const problems: string[] = []
  const need = (name: string) => {
    const value = env[name]?.trim()
    if (!value) problems.push(`${name} is not set`)
    return value ?? ''
  }
  return { problems, need }
}

function finishSupabase(env: NodeJS.ProcessEnv, supabaseUrl: string, publishableKey: string): SupabaseConfig {
  if (!/^https:\/\/[^/]+$/.test(supabaseUrl) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(supabaseUrl)) {
    throw new ConfigError('SUPABASE_URL must look like https://<ref>.supabase.co')
  }
  assertPublishable(publishableKey)
  const consoleUrl = env.CONSOLE_URL?.trim().replace(/\/+$/, '') || null
  return { supabaseUrl, publishableKey, consoleUrl }
}

/** Settings for the remote (HTTP) face: callers bring their own Supabase sign-in, so no bots or project list. Hosted with the console, its VITE_ settings stand in. */
export function readSupabaseConfig(env: NodeJS.ProcessEnv = process.env): SupabaseConfig {
  const withConsole = { ...env }
  for (const name of ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY']) withConsole[name] = env[name]?.trim() || env[`VITE_${name}`]
  const { problems, need } = reader(withConsole)
  const supabaseUrl = need('SUPABASE_URL').replace(/\/+$/, '')
  const publishableKey = need('SUPABASE_PUBLISHABLE_KEY')
  if (problems.length) throw new ConfigError(`second-brain-mcp is not configured:\n- ${problems.join('\n- ')}`)
  return finishSupabase(withConsole, supabaseUrl, publishableKey)
}

/** Settings for the local (stdio) face: the repo's projects and a bot login for each. */
export function readConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const { problems, need } = reader(env)
  const supabaseUrl = need('SUPABASE_URL').replace(/\/+$/, '')
  const publishableKey = need('SUPABASE_PUBLISHABLE_KEY')
  const projects = (env.SECOND_BRAIN_PROJECTS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  if (projects.length === 0) problems.push("SECOND_BRAIN_PROJECTS is not set; list this repo's project slugs, e.g. 'kareernxt'")
  for (const slug of projects) if (!SLUG.test(slug)) problems.push(`'${slug}' in SECOND_BRAIN_PROJECTS is not a project slug`)
  if (new Set(projects).size !== projects.length) problems.push('SECOND_BRAIN_PROJECTS lists a project twice')

  const bots: Record<string, BotLogin> = {}
  for (const slug of projects) bots[slug] = { email: need(botEnvName(slug, 'EMAIL')), password: need(botEnvName(slug, 'PASSWORD')) }

  if (problems.length) throw new ConfigError(`second-brain-mcp is not configured:\n- ${problems.join('\n- ')}`)
  return { ...finishSupabase(env, supabaseUrl, publishableKey), projects: projects as [string, ...string[]], bots }
}
