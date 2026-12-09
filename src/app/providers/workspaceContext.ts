// Workspace context object, kept apart from the provider so fast refresh keeps working.
import { createContext } from 'react'
import type { Project } from '@/lib/data'

export type WorkspaceContextValue = {
  /** Projects the signed-in user is a member of. */
  projects: Project[]
  /** The project every record read and write is scoped to; null while loading or when the user has no project. */
  current: Project | null
  /** Switches the current project by slug and remembers the choice in this browser. */
  setCurrent: (slug: string) => void
  /** True while the signed-in user's projects are first loading. */
  loading: boolean
  error: Error | null
  /** Re-reads memberships, so a newly granted project shows up without signing out. */
  refetch: () => Promise<Project[]>
}

export const WorkspaceContext = createContext<WorkspaceContextValue | null>(null)
