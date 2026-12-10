// Who the tools act as and which projects they can open: project bots for local (stdio) use, or the caller's own Supabase sign-in for remote (HTTP) use.
import { createClient, isAuthRetryableFetchError, type SupabaseClient } from '@supabase/supabase-js'
import type { Config, SupabaseConfig } from './config.ts'
import { fromDb, ToolError } from './errors.ts'

export type Project = { id: string; slug: string; name: string }
export type Membership = Project & { role: string }
export type ProjectSession = { project: Project; db: SupabaseClient }

/** The caller's view of the data: every database call goes through a client signed in as them, so row-level security decides access. */
export type Workspace = {
  /** 'local' acts as project bots for one repo; 'remote' acts as the signed-in person. */
  mode: 'local' | 'remote'
  /** Who the calls run as, for messages. */
  actor: string
  /** Projects the caller can open, by slug. */
  projects(): Promise<Membership[]>
  /** Opens a project by slug; with no slug, the default (local) or the only project (remote). */
  open(slug: string | undefined): Promise<ProjectSession>
}

const NO_STORAGE = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } as const

// Picks the project a call names, or the only one when it names none; errors list the choices so the model can retry.
export function pickProject(memberships: Membership[], slug: string | undefined): Membership {
  const slugs = memberships.map((m) => m.slug).join(', ')
  if (memberships.length === 0) throw new ToolError('This account is not a member of any project yet. Ask a project owner to add it in the Marketing OS console.')
  if (!slug) {
    const [only] = memberships
    if (memberships.length === 1 && only) return only
    throw new ToolError(`Name the project: pass project as one of ${slugs}.`)
  }
  const found = memberships.find((m) => m.slug === slug)
  if (!found) throw new ToolError(`No project '${slug}' for this account. Its projects: ${slugs}.`)
  return found
}

// Local: one signed-in client per project, as that project's bot user; signs in lazily and retries a failed sign-in on the next call.
export function localWorkspace(config: Config): Workspace {
  const cache = new Map<string, Promise<ProjectSession>>()

  async function signIn(slug: string): Promise<ProjectSession> {
    const bot = config.bots[slug]
    if (!bot) throw new ToolError(`Project '${slug}' is not enabled for this repo. Enabled: ${config.projects.join(', ')}.`)
    // No auto-refresh timer: each request asks for the session, and supabase-js refreshes an expired token then.
    const db = createClient(config.supabaseUrl, config.publishableKey, { auth: NO_STORAGE })
    const { error } = await db.auth.signInWithPassword(bot)
    if (error && isAuthRetryableFetchError(error)) throw new ToolError(`Could not reach Supabase to sign in the ${slug} bot (${error.message}). Try again in a moment.`)
    if (error) throw new ToolError(`The ${slug} bot could not sign in (${error.message}). Check its email and password in second-brain-mcp/.env.`)
    const { data, error: projectError } = await db.from('projects').select('id, slug, name').eq('slug', slug).maybeSingle()
    if (projectError) throw new ToolError(`Could not load project '${slug}': ${projectError.message}`)
    if (!data) throw new ToolError(`The ${slug} bot is not a member of project '${slug}'. Add it to project_members as an editor.`)
    return { project: data as Project, db }
  }

  function get(slug: string): Promise<ProjectSession> {
    let session = cache.get(slug)
    if (!session) {
      session = signIn(slug)
      cache.set(slug, session)
      session.catch(() => cache.delete(slug))
    }
    return session
  }

  return {
    mode: 'local',
    actor: 'the project bots',
    async projects() {
      const sessions = await Promise.all(config.projects.map(get))
      return sessions.map(({ project }) => ({ ...project, role: 'editor (bot)' }))
    },
    open: (slug) => get(slug ?? config.projects[0]),
  }
}

export type Caller = { token: string; userId: string; email: string | null }

// Remote: one client per request carrying the caller's verified access token, so every query, Storage and Edge Function call runs as them.
export function remoteWorkspace(config: SupabaseConfig, caller: Caller): Workspace {
  const db = createClient(config.supabaseUrl, config.publishableKey, { accessToken: async () => caller.token, auth: NO_STORAGE })
  let memberships: Promise<Membership[]> | undefined

  async function load(): Promise<Membership[]> {
    const { data, error } = await db.from('project_members').select('role, project:projects(id, slug, name)').eq('user_id', caller.userId)
    if (error) throw fromDb(error)
    const rows = data as unknown as { role: string; project: Project | null }[]
    return rows
      .filter((r): r is { role: string; project: Project } => r.project !== null)
      .map((r) => ({ ...r.project, role: r.role }))
      .sort((a, b) => a.slug.localeCompare(b.slug))
  }

  const projects = () => {
    memberships ??= load()
    memberships.catch(() => (memberships = undefined))
    return memberships
  }

  return {
    mode: 'remote',
    actor: caller.email ?? 'the signed-in user',
    projects,
    async open(slug) {
      const { id, slug: s, name } = pickProject(await projects(), slug)
      return { project: { id, slug: s, name }, db }
    },
  }
}
