// Reads the workspace (the user's projects and the current one); must be used under WorkspaceProvider.
import { useContext } from 'react'
import { WorkspaceContext } from '@/app/providers/workspaceContext'
import type { Project } from '@/lib/data'

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext)
  if (!ctx) throw new Error('useWorkspace must be used within WorkspaceProvider')
  return ctx
}

// The current project inside the signed-in app; RequireAuth only renders the app once one exists.
export function useCurrentProject(): Project {
  const { current } = useWorkspace()
  if (!current) throw new Error('No current project: useCurrentProject must be used inside RequireAuth')
  return current
}
