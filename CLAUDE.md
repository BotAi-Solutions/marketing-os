# Botai Console

Marketing OS UI. Stack: Vite 8, React 19, TypeScript (strict), Tailwind v4, shadcn/ui (Radix, Nova preset), React Router, TanStack Query, sonner. Phase 1 runs on mock data; phase 2 adds Supabase (see README).

## Project skills (`.claude/skills/`)

Load the matching skill before working:

- **design-system**: any styling, colors, typography, spacing, theming
- **one-line-comments**: every file created or edited
- **folder-structure**: creating files, adding sections/fields/pages, deciding where code lives
- **shadcn-ui**: adding, using or customizing UI components
- **supabase** / **supabase-postgres-best-practices**: phase 2 backend work

## Commands

- `npm run dev` starts the dev server
- `npm run build` type-checks and builds
- `npm run lint` runs oxlint
- `npm run typecheck` runs tsc only
- `npx shadcn@latest add <component>` adds a UI primitive

## Non-negotiables

- The registry (`src/lib/schema/sections.ts`) is the source of truth. Add fields/sections there, never as one-off pages.
- UI talks to data only through `src/hooks/useRecords.ts`. Never import `repository` or touch `localStorage` for records in components.
- The backend swap points are `src/lib/data/index.ts` and `src/lib/auth/index.ts`, and nothing else.
- Status colors come only from `statusTone()` in `src/lib/status.ts`. No other hard-coded colors.
- Import via `@/…`, never relative `../`. Named exports only.
- Line 1 of every hand-written file is a one-line purpose comment.
- Only the Supabase publishable key may be used in the browser.
- Records are per project (tenant). Data goes through the hooks, which pass the current project. Every new table gets `project_id`, composite `(project_id, id)` foreign keys and the project-member RLS policy (see `…_multi_tenancy.sql`); rerun both scripts in `supabase/checks/` (inside `begin … rollback`) after schema changes.
- Uploaded files live in the private `assets` Storage bucket at `<project_id>/<uuid>/<name>`, scoped by `storage.objects` policies. Show them only through signed URLs (`useFileUrls`), never public ones, and delete them through the Storage API (`repository.removeFiles`), never SQL.
- `second-brain-mcp/` is the MCP server: its own npm package and CLAUDE.md, not part of the Vite app. This project's Vercel deployment serves it at `/mcp` through `api/mcp.js` (bundle built by `npm run build:mcp`). It validates records against a snapshot of the registry: after any change to `sections.ts`, run `npm run registry` in `second-brain-mcp/`.
- Remote MCP access uses personal MCP tokens, not OAuth. `mcp_tokens` (per user, so the one table without `project_id`) stores only SHA-256 hashes, and the token is shown once in the browser. The `mcp-auth` Edge Function is the only code with the service role, limited to column grants on `mcp_tokens`. Never store or log a raw token. A token's permissions are `scope` (`read` or `write`) and `include_prospects`; only `write` tokens get tools that change data, and Prospects stay hidden without the flag. Never add a scope or widen what one allows without a migration.
- The Second Brain (`brain_documents`) stores `gemini-embedding-2` vectors at 768 dimensions. Query vectors must come from the same model, and every vector records its `embedding_model`.
