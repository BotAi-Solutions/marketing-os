// Route errorElement: reloads once when a page's code is stale (after a deploy or dev re-bundle), otherwise shows a retryable error.
import { isRouteErrorResponse, useRouteError } from 'react-router'
import { ErrorState } from '@/components/shared/States'

const RELOAD_KEY = 'botai-console:chunk-reload-at'

// Browsers word a failed lazy import differently (Chrome, Safari, Firefox).
const isStaleChunk = (error: unknown) =>
  error instanceof Error &&
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(error.message)

// Reloads at most once per minute so a genuinely missing file can't cause a reload loop.
function reloadOnce(): boolean {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0)
    if (Date.now() - last < 60_000) return false
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()))
  } catch {
    return false
  }
  window.location.reload()
  return true
}

export function RouteError() {
  const error = useRouteError()

  if (isStaleChunk(error) && reloadOnce()) return null

  const message = isStaleChunk(error)
    ? 'This page was updated while it was open. Reload to get the latest version.'
    : isRouteErrorResponse(error)
      ? `${error.status} ${error.statusText}`
      : error instanceof Error
        ? error.message
        : 'An unexpected error occurred.'

  return (
    <div className="px-4 py-6 sm:px-6">
      <ErrorState message={message} onRetry={() => window.location.reload()} />
    </div>
  )
}
