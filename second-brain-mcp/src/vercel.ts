// Vercel Function entry (bundled to dist/vercel.mjs): builds the remote app from environment variables on first use and serves every request through it.
import { ConfigError, readSupabaseConfig } from './config.ts'
import { createHttpApp, type HttpApp } from './http.ts'

let app: HttpApp | undefined

export default {
  async fetch(request: Request): Promise<Response> {
    try {
      app ??= createHttpApp(readSupabaseConfig())
    } catch (error) {
      // A missing setting is reported (names only, never values) instead of crashing every request.
      const message = error instanceof ConfigError ? error.message : 'The server could not start.'
      console.error(message)
      return Response.json({ error: 'server_misconfigured', message }, { status: 500 })
    }
    return app.fetch(request)
  },
}
