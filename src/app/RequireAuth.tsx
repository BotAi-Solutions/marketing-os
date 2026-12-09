// Route guard: waits for the session and projects, then sends users to sign in, set a password, wait for a project, or into the app.
import { Navigate, Outlet, useLocation } from 'react-router'
import { FullPageSpinner } from '@/components/shared/FullPageSpinner'
import { useAuth } from '@/hooks/useAuth'
import { useWorkspace } from '@/hooks/useWorkspace'
import { AccessPending } from '@/pages/AccessPending'

export function RequireAuth() {
  const { session, loading } = useAuth()
  const workspace = useWorkspace()
  const location = useLocation()

  if (loading) return <FullPageSpinner />
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  if (session.needsPassword) return <Navigate to="/set-password" replace />
  if (workspace.loading) return <FullPageSpinner />
  // No membership yet (or memberships failed to load): the app would only show empty lists.
  if (!workspace.current) return <AccessPending />
  return <Outlet />
}
