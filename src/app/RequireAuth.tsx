// Route guard: waits for the session, then sends users to sign in, set a password, wait for approval, or into the app.
import { Navigate, Outlet, useLocation } from 'react-router'
import { FullPageSpinner } from '@/components/shared/FullPageSpinner'
import { useAuth } from '@/hooks/useAuth'
import { AccessPending } from '@/pages/AccessPending'

export function RequireAuth() {
  const { session, loading } = useAuth()
  const location = useLocation()

  if (loading) return <FullPageSpinner />
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  if (session.needsPassword) return <Navigate to="/set-password" replace />
  if (!session.user.approved) return <AccessPending />
  return <Outlet />
}
