// Loads the signed-in user's projects and holds the current one, which scopes every record query.
import { useState, type ReactNode } from 'react'
import { WorkspaceContext } from '@/app/providers/workspaceContext'
import { useAuth } from '@/hooks/useAuth'
import { useProjects } from '@/hooks/useRecords'

const STORAGE_KEY = 'botai-console:project'

// Reads the remembered project slug, tolerating blocked storage.
function readStoredSlug(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth()
  // Users still choosing a password after an invite link are not in the app yet.
  const userId = session && !session.needsPassword ? session.user.id : null
  const query = useProjects(userId)
  const [slug, setSlug] = useState<string | null>(readStoredSlug)

  const projects = query.data ?? []
  // A remembered slug the user no longer has access to falls back to their first project.
  const current = projects.find((p) => p.slug === slug) ?? projects[0] ?? null

  const setCurrent = (next: string) => {
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // Storage blocked: the choice lasts for this session only.
    }
    setSlug(next)
  }

  return (
    <WorkspaceContext
      value={{
        projects,
        current,
        setCurrent,
        loading: userId !== null && query.isPending,
        error: query.error,
        refetch: async () => (await query.refetch()).data ?? [],
      }}
    >
      {children}
    </WorkspaceContext>
  )
}
