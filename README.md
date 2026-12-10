# Botai Console

One place to plan, create, test, publish and optimize marketing content.

```
Plan (Campaign) → Create (Hooks + Prompts) → Test (Variants under an Experiment)
  → Publish → Measure (Metrics Log) → Learn (winner feeds the Hook Library)
```

**Phase 1** (this repo today) is the complete UI running on local mock data. **Phase 2** swaps in Supabase without touching UI code.

Stack: Vite, React 19, TypeScript (strict), Tailwind v4, shadcn/ui (Radix, Nova), React Router, TanStack Query, sonner.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173 (add -- --port 5174 if 5173 is taken)
npm run build      # type-check + production build
npm run lint       # oxlint
```

**Hosting:** Vercel (Vite preset), live at https://marketing-os-taupe-psi.vercel.app. The same deployment serves the MCP server at https://marketing-os-taupe-psi.vercel.app/mcp (see "MCP server" below). `vercel.json` does three things:
- It builds the MCP bundle at install time (`npm run build:mcp`).
- It routes `/mcp` and `/mcp/<token>` to `api/mcp.js`.
- It sends every other path except real files, `/assets/*`, `/api/*` and `/.well-known/*` to `index.html`, so a refresh or a shared link like `/login` or `/hooks/<id>` opens the app instead of a 404.

Sign in with a Supabase account that an admin has added to at least one project (see Phase 2 below). Records live in Supabase. For a fully offline demo, switch `src/lib/auth/index.ts` back to `createMockAuth()` and `src/lib/data/index.ts` back to `createMockRepository()`: a demo user is signed in automatically and belongs to both projects, data lives in `localStorage` per project, and **Reset demo data** in the user menu restores the samples.

## Architecture

```
            ┌──────────────────────────── UI ─────────────────────────────┐
            │ pages/Dashboard  pages/SectionPage  components/data/*       │
            └──────────────┬───────────────────────────────┬──────────────┘
                 reads the registry               calls hooks only
                           │                               │
  lib/schema/sections.ts ◄─┘           hooks/useRecords.ts (React Query)
  (16 sections, fields,                                    │
   formulas, relations)                     lib/data/index.ts → repository
                           ▲                               │
                           └──────── mockRepository.ts ◄───┘   ← phase 2: supabaseRepository.ts
                                     (localStorage + seed.ts)
```

### 1. Schema registry: the single source of truth

`src/lib/schema/sections.ts` describes every section: its URL key, table name, labels, icon, sidebar group, title label, status field, board flag and fields. The types live in `src/lib/schema/types.ts`.

| Field type | Stored as | Notes |
|---|---|---|
| `text` `url` `email` `date` | `string \| null` | dates are `YYYY-MM-DD` |
| `longtext` | `string \| null` | `monospace` / `copyable` options |
| `number` | `number \| null` | `default`, `format: 'currency'` |
| `checkbox` | `boolean` | |
| `select` / `multiselect` | `string` / `string[]` | `options` |
| `rating` | `number` 1–5 | |
| `relation` (single) | `<name>_id: string \| null` | FK in phase 2 |
| `relation` (many) | `<name>: string[]` of ids | junction table in phase 2 |
| `formula` | **not stored** | computed on read; `sql` holds the matching generated-column expression |
| `file` | `{ path, name, type, size, width?, height? } \| null` (`jsonb`) | `accept` MIME types, `maxBytes`; the bytes live in Storage |

Every record also has `id` (uuid), `title`, `created_at` and `updated_at`.

The sidebar, routes, table columns (`table: true`, at most 5), record-sheet inputs, board columns (the status options) and dashboard bars are all generated from the registry. There are no per-section pages.

### 2. Repository: the swappable backend

```ts
// src/lib/data/repository.ts
interface Repository {
  listProjects(): Promise<Project[]>                                         // the user's memberships; [] = not approved
  list(projectId, sectionKey): Promise<Row[]>                                // formulas computed
  save(projectId, sectionKey, id | null, values: Partial<Row>): Promise<Row>  // null = create; partial updates
  remove(projectId, sectionKey, id): Promise<void>                           // clears references elsewhere
  lookup(projectId, sectionKey): Promise<{ id; title }[]>                    // for relation pickers
  uploadFile(projectId, file): Promise<FileRef>                              // stores the bytes, returns what the record keeps
  fileUrls(projectId, paths): Promise<Record<path, url>>                     // short-lived URLs for showing files
  downloadUrl(projectId, file): Promise<string>                              // URL that downloads under the original name
  removeFiles(projectId, paths): Promise<void>
  resetDemoData?(): Promise<void>                                            // mock only
}
```

Every record call is scoped to one project (tenant): `botai-services` or `kareernxt`. `src/lib/data/mockRepository.ts` keeps one in-memory store per project, persisted to `localStorage`. It adds about 150 ms of latency so loading states are real. botai-services seeds from `seed.ts` (B2B services) and kareernxt from `seedKareernxt.ts` (India B2C EdTech: Hinglish hooks, Reels/Shorts, WhatsApp). Deleting a record also nulls single relations and strips it from many-relation arrays, mirroring `on delete set null` and junction cascades. `src/lib/data/index.ts` exports the one `repository` the app uses.

### 3. Hooks: the only door into data

`src/hooks/useRecords.ts` provides `useRows`, `useSaveRow` (with optimistic updates and rollback), `useDeleteRow`, `useLookup`, plus `useManyRows` for the dashboard and backlinks, and `useProjects` for memberships. File hooks: `useFileUrls` (one batched request per view, URLs reused for 45 minutes), `useUploadFile`, `useDownloadUrl`, `useRemoveFiles` and `useCreateFromFile` (upload plus a new record in one step). Record hooks read the current project from `useWorkspace()` and key their caches by it, so switching workspaces never shows another project's rows. UI components never touch `localStorage` or the repository directly.

`app/providers/WorkspaceProvider.tsx` loads the user's projects and holds the current one (remembered per browser). The **Workspace Switcher** at the top of the sidebar changes it and returns to that project's dashboard.

### 4. Auth behind an interface

`src/lib/auth/types.ts` defines `AuthService` (`signIn`, `signOut`, `getSession`, `sendPasswordReset`, `updatePassword`, `linkError`, `onChange`). `supabaseAuth.ts` is the live implementation; `mockAuth.ts` auto-signs-in a demo user. `RequireAuth` guards every route except `/login` and `/set-password`: signed-out users go to `/login`, users arriving from an invite or reset link go to `/set-password`, and signed-in users who are not a member of any project see `AccessPending` (its **Check again** re-reads memberships, no sign-out needed). Signing out clears the query cache.

### Record pages: edit with a live preview, or read

Clicking a row or board card opens `/<section>/<id>`; **New** opens `/<section>/new`.

- **Edit** (default): the form on the left and a live preview on the right that updates as you type, including formulas. Below `lg` the preview is hidden in Edit mode, and **Read** shows it.
- **Read**: the content as it will ship, plus a Details sidebar with metadata and linked records.
- The sticky header has a breadcrumb, a status picker, the Edit/Read toggle (remembered), Delete and Save (also ⌘S / Ctrl+S).
- Unsaved edits are guarded on in-app navigation (a confirm dialog) and on browser reload or close.
- Each section's `preview` kind in the registry picks the renderer: `linkedin` (feed post with "see more" fold), `shortVideo` (9:16 Reel/Short frame with the on-screen hook, action rail and caption, plus the script with a spoken-length check), `article` (search-result snippet with length checks, then the rendered Markdown `body`), `landing` (browser-framed hero), `caseStudy`, `prompt` (with `{{variables}}` highlighted), `asset` (the stored image or PDF at full size with Download and Open), or `document` (generic, built from fields).
- Markdown is rendered by a small built-in renderer that never injects HTML.

### Gallery sections and file uploads

A section with `gallery: { field, defaults }` in the registry (today: **Assets**) gets a third view, a thumbnail grid, which becomes its default.

- **Upload:** the header **Upload** button takes several files at once, and files dropped anywhere on the list upload too. Each file becomes a new record titled from its file name, with the first status and `defaults(file)` applied (Assets types PDFs as `Deck/PDF` and the rest as `Image`). Three upload at a time, with placeholder cards and one summary toast.
- **Cards:** each card shows its thumbnail, title, type, size, pixel size and status. Its menu offers Download and Delete. Records without a file show as Link or No file cards.
- **Editing:** in the record form a `file` field is a drop area with Replace, Download and Remove.
- **Limits:** Assets accepts JPG, PNG, WebP, GIF, SVG and PDF up to 20 MB, checked in the browser (`fileProblem` in `src/lib/files.ts`) and again by the bucket.
- **Cleanup:** saving a record deletes any file it no longer points at, and deleting a record deletes its files. Uploads abandoned in an unsaved form are deleted when you leave the page.
- **Demo mode:** the mock repository keeps uploads in memory as browser blobs, so they last until a reload.

### Status colors

`src/lib/status.ts` → `statusTone(status)` is the one mapping used by badges, board column headers and dashboard bars. It is the only file that uses palette colors, and it includes dark-mode variants. Everything else uses design tokens from `src/styles/globals.css`.

## Folder layout

```
src/
  app/            App, router, RequireAuth, providers/ (Theme, Auth, Workspace, QueryClient, Toaster)
  pages/          Dashboard, SectionPage (list for all 16 sections), RecordPage (/:section/:id), McpAccess (/settings/mcp), Login, NotFound
  components/
    data/         DataTable, KanbanBoard, FieldInput, FieldDisplay, RelationPicker, RelationLinks, StatusBadge, Backlinks
    record/       RecordForm (editor column), DetailsPanel (read-mode sidebar)
    preview/      RecordPreview → LinkedIn / ShortVideo / Article / Landing / CaseStudy / Prompt / Document previews, Markdown
    dashboard/    FillChecklist, KpiCards, MetricsSummary, StatusBars
    mcp/          CopyField, CreateMcpTokenDialog, McpTokenTable (the MCP access page)
    layout/       AppShell, Sidebar, WorkspaceSwitcher, BrandMark
    shared/       PageHeader, States, SectionIcon, Toaster, FullPageSpinner
    ui/           shadcn/ui primitives (generated)
  config/         dashboard.ts (checklist targets, KPI rules)
  hooks/          useRecords, useRecordEditor, useAuth, useMcpTokens, useTheme, usePersistentState
  lib/
    schema/       types, field builders, sections registry, helpers
    data/         repository interface, mockRepository, seed, index (the swap point)
    auth/         AuthService interface (sign-in and MCP tokens), supabaseAuth, mockAuth, mcpToken, index (the swap point)
    supabase/     client.ts: the shared browser client (phase 2; used only by lib/data and lib/auth)
    status.ts     status → color mapping
    format.ts     number/date/url formatters
    mcp.ts        MCP server URL, connector URL and Claude Code command
  styles/         globals.css design tokens
api/mcp.js        Vercel Function serving the second-brain-mcp bundle at /mcp
```

## How to add a field

1. Add it to the section's `fields` in `src/lib/schema/sections.ts` using a builder, e.g. `text('utm_campaign')`, `select('tier', ['A', 'B'])`, `one('owner_id', 'people')`, `many('tags', 'tags')`.
2. Add `{ table: true }` if it should be a table column (at most 5), or `{ group: 'Content' | 'Performance' | 'Links' }` to move it in the record sheet.
3. For a computed value, use `formula(name, 'percent' | 'currency' | 'number', sqlExpression, (row) => …)`.
4. Optionally add sample values in `seed.ts`, then use **Reset demo data**.

That's it. The table, sheet, filters and dashboard pick it up automatically.

## How to add a section

1. Append a `SectionDef` to `sections` with a unique `key` (the URL slug), `table`, labels, `icon` (add the lucide icon to `IconName` in `types.ts` and to `components/shared/SectionIcon.tsx`), `group`, `statusField`, `board`, and optionally a `preview` kind.
2. Add seed rows under the same key in `seed.ts`.
3. Optionally add a checklist target in `src/config/dashboard.ts`.

The sidebar link, routes `/<key>` and `/<key>/<id>`, table, board, record page and dashboard bar appear automatically. For a bespoke preview, add a component in `components/preview/` and a `PreviewKind`.

## Phase 2: Supabase

The `.env` already holds `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (typed in `src/types/env.d.ts`). Only the publishable key may be used in the browser.

1. **Schema (done).** `supabase/migrations/…_init_schema.sql` was generated from the registry: one table per section (`section.table`) with `id uuid`, `title text not null default 'Untitled'`, `created_at`/`updated_at` (kept current by a trigger).
   - `select` → `text` with a `check (col in (...))` constraint; the status field defaults to its first option
   - `multiselect` → `text[] not null default '{}'`, checked against the options
   - `number` → `numeric`; `checkbox` → `boolean not null default false`; `rating` → `smallint` 1–5
   - single relation → `<name>_id uuid references <target> on delete set null`, indexed
   - many relation → junction table `<table>_<name>(<table>_id, <target>_id)` with `on delete cascade`
   - `formula` → `numeric generated always as (<field.sql>) stored` (read-only: never send it in writes)
   - **Multi-tenancy (`…_multi_tenancy.sql`):** `projects` (`botai-services`, `kareernxt`) and `project_members (project_id, user_id, role)`. Every table, junctions included, has `project_id`, and every relation is a composite foreign key on `(project_id, id)`, so a link can never cross projects, even for someone in both. `supabase/checks/multi_tenancy_isolation.sql` proves it (run it with psql inside `begin … rollback`).
   - **India B2C (`…_india_b2c_short_videos.sql`):** Instagram Reels, YouTube Shorts, WhatsApp and Reddit in every channel list (shared by all projects), EdTech, a `language` field (English / Hindi / Hinglish), the `short_videos` section with its junctions, and `metrics_log.short_video_id`. It was generated from the registry, and the live schema was compared column by column against it.
   - **Second Brain (`…_second_brain.sql`):** `brain_documents` holds curated product context (`feature_brief`, `roadmap`, `gtm_playbook`, `catalog_summary`) and marketing context (`campaign`, `pillar_icp`, `hook`, `idea`, `experiment`, `research`, `case_study`) per project, keyed by `(project_id, source, external_id)` so a sync can upsert repeatedly.
     - **Vectors:** `vector(768)` from `gemini-embedding-2`. Each row records its `embedding_model`.
     - **Stale vectors:** editing `title` or `content` without sending a new vector clears the old one.
     - **Avoiding paid re-embeds:** `content_hash` lets the upsert skip re-embedding unchanged text.
     - **Search:** `hybrid_search_brain(project, query_text, query_embedding, match_count, filter_source, filter_doc_types)` fuses full-text (any query word may match, ranked by `ts_rank_cd` with titles weighted above bodies) and cosine similarity (HNSW, with pgvector's iterative scan so the project filter cannot starve results) by Reciprocal Rank Fusion. Pass `query_embedding = null` for keyword-only search.
     - **Access:** the function runs as the caller, so RLS keeps it inside the caller's projects.
     - **Check:** `supabase/checks/second_brain_search.sql` covers search behaviour.
     - **Switching embedding model:** re-embed every row whose `embedding_model` differs. If the size changes, alter the column and rebuild `brain_documents_embedding_idx`.
   - **Asset uploads (`…_asset_uploads.sql`):**
     - **Bucket:** a private Storage bucket `assets` (20 MB per file; JPG, PNG, WebP, GIF, SVG and PDF only).
     - **Paths:** `<project id>/<random uuid>/<file name>`.
     - **Access:** `storage.objects` policies let project members read, upload and delete files in their project's folder. Nobody can overwrite a file, and there are no public URLs.
     - **Display:** the app shows files through signed URLs that last an hour. Downloads use 60-second URLs that keep the original name.
     - **Records:** `assets.file` holds the file reference, and a check ties its path to the row's own project folder.
     - **Videos:** video asset types and video-only AI tools were removed; videos live in Short Videos.
     - **Deleting files:** always go through the Storage API (`repository.removeFiles` or the dashboard). Storage blocks SQL deletes from `storage.objects`.
   - **MCP tokens (`…_mcp_tokens*.sql`):** `mcp_tokens` holds each user's personal MCP tokens, as SHA-256 hashes only. It belongs to a user, not a project.
     - **Users:** read their own rows (never the hash or the cached session) and create or delete them. Only project members can create tokens, at most 10 each, lasting at most a year.
     - **Permissions per token:** `scope` is `read` (the default) or `write`, and `include_prospects` (off by default) decides whether the app sees Prospects. Both are fixed when the token is created.
     - **Service role:** used only by the `mcp-auth` Edge Function, with column-limited grants. See "MCP server" below.
   - **Access:** RLS on every table, `anon` revoked. A signed-in user reads and writes a row only if they are a member of its project; users cannot add memberships themselves. Approve someone in the SQL editor (takes effect on their next **Check again**, no sign-out):
     ```sql
     insert into public.project_members (project_id, user_id)
     select p.id, u.id from public.projects p, auth.users u
     where p.slug = 'botai-services' and u.email = 'person@example.com';
     ```
   - A registry change needs a new migration: `npx supabase migration new <name>`. Apply with `npx supabase db push --remote=<pooler connection string> --yes` (CLI v3; `--db-url` is deprecated), then rerun both scripts in `supabase/checks/` with psql inside `begin … rollback`.
2. **Repository.** Write `src/lib/data/supabaseRepository.ts` implementing `Repository`:
   - `list`: select the columns and aggregate junction ids back into `string[]`, so rows keep the same shape
   - `save`: insert or update the scalar columns, then sync junction rows for any many-relation in `values`
   - `remove`: delete the row; the FKs and cascades handle the rest
   - `lookup`: `select id, title`
   - leave `resetDemoData` undefined, which hides the menu item
3. **Auth (done, live).** `src/lib/auth/supabaseAuth.ts` handles email/password sign-in, password reset emails, and invite/reset links (which route to `/set-password`). There is no sign-up form: add people from the dashboard (Authentication → Users → Invite user), then add them to a project with the SQL above. In the dashboard, set Authentication → URL Configuration → Site URL to the app's URL (e.g. `http://localhost:5174`) so invite and reset links come back to the app.
4. **Swap data (done, live).** `src/lib/data/index.ts` exports `createSupabaseRepository()`. Switch it back to `createMockRepository()` for the offline demo. Nothing under `components/` or `pages/` changes.

Out of scope for phase 1: real auth, Notion import, scheduling and automation, AI generation, multi-user.

## Second Brain API (`brain` Edge Function)

`supabase/functions/brain/` is the one server piece that holds a secret, the Gemini key. MCP servers and `brain:sync` scripts call it to search and save curated context.

### Calling it

Every call sends a signed-in user's access token in `Authorization: Bearer …` and the publishable key in `apikey`. The caller can be a person or a project's bot user. The function queries as that user, so RLS keeps every call inside the projects they belong to. A project they aren't in reads as 404. `project` is a slug such as `kareernxt`, or the project's id.

| Call | Body | Returns |
| --- | --- | --- |
| `GET /functions/v1/brain` | none | The caller's email, their projects, and `mode` (`keyword` or `hybrid`) |
| `POST /functions/v1/brain/search` | `{ project, query, source?, doc_types?, match_count? }` (1–50, default 10) | `{ mode, results }` from `hybrid_search_brain`, plus a `warning` if embedding the query failed and results fell back to keywords |
| `POST /functions/v1/brain/upsert` | `{ project, documents: [{ source, doc_type, external_id, title, content, metadata? }] }` (up to 100), or one document's fields at the top level | `{ saved, embedded, documents: [{ id, external_id, has_vector, … }] }` |
| `POST /functions/v1/brain/embed-missing` | `{ project, limit? }` (1–100, default 25) | `{ embedded, remaining }`. Repeat until `remaining` is 0 |

**How upsert behaves:**
- **Matching:** documents are matched on `(project, source, external_id)`, so repeating a sync never creates duplicates.
- **Replacing:** `title`, `content` and `metadata` are replaced on every upsert.
- **Re-embedding:** only new or changed text is re-embedded, compared using `content_hash`.
- **When embedding fails:** documents are still saved, keyword-searchable, with a `warning`.

### Hybrid search (Gemini key)

**On since 2026-12-10.** The `GEMINI_API_KEY` secret is set, so every saved document gets a vector and search is hybrid (keywords and meaning). `GET /functions/v1/brain` reports `mode: "hybrid"`. Without the secret, documents are saved without vectors and search falls back to keywords only.

To set or rotate the key (no redeploy needed):
1. Set it:
   ```sh
   npx supabase secrets set GEMINI_API_KEY=<key> --remote=llcywujnkajyceholvfl --yes
   ```
2. Call `embed-missing` for each project until `remaining` is 0. This only matters for documents saved while there was no key, or saved with another model.

No code changes are needed. Vectors are `gemini-embedding-2` at 768 dimensions. Documents use Google's `title: … | text: …` input format and queries use `task: search result | query: …`.

### Bot users

Each project has one bot user that machines sign in as: `brain-bot+botai-services@botaisolutions.com` and `brain-bot+kareernxt@botaisolutions.com`. Each is an `editor` of its own project only, so RLS confines it to that project. Their passwords are in `.env` (`BRAIN_BOT_*`, see `.env.example`).

An MCP server or sync script works like this:
1. Signs in with `supabase.auth.signInWithPassword` using the publishable key.
2. Calls this function with the session's access token.
3. Reads and writes records through supabase-js under the same RLS.

To add a bot for a new project: create the user in the dashboard (Authentication → Add user, auto-confirm), then insert a `project_members` row with `role = 'editor'`.

### MCP server (`second-brain-mcp/`)

The MCP server lives in `second-brain-mcp/` in this repo. It is a separate npm package with its own README and tests, and is not part of the Vite build. This console's Vercel deployment serves its bundle through `api/mcp.js`. It has two faces:

- **Local (stdio)**, for AI coding sessions:
  - Each call runs as the project's bot under row-level security, the same as above.
  - This repo's `.mcp.json` registers it with both projects (`SECOND_BRAIN_PROJECTS`).
- **Remote (HTTP at `/mcp`)**, for ChatGPT, Claude and other MCP clients:
  - **Tokens, not OAuth.** People create **MCP tokens** under user menu → **MCP access** (`/settings/mcp`). The page shows each token once, with the connector URL for ChatGPT and claude.ai (`/mcp/<token>`) and a ready Claude Code command (`Authorization: Bearer <token>`).
  - **Permissions.** Each token is **Read only** or **Read and write**, and may **include prospects**. Only read-and-write tokens get the tools that change data; Prospects stay hidden unless the token includes them.
  - **Who it runs as.** The `mcp-auth` Edge Function swaps a token for a session of its owner, so every call runs as that person under row-level security.
  - **Revoking.** Deleting a token in the console cuts the app off within a minute.
- **Tools:** everything the console does, in 14 tools, plus `search` and `fetch` on the remote face for ChatGPT deep research (see its README for details):
  - **Read:** `list_projects`, `brain_search`, `marketing_dashboard`, `marketing_list_sections`, `marketing_list_records`, `marketing_get_record`, `marketing_describe_section`, `marketing_get_file_link`.
  - **Write** (read-and-write tokens and the local face): `marketing_create_record`, `marketing_create_records` (a linked set in one call), `marketing_update_record`, `marketing_delete_record` (with title confirmation), `marketing_upload_file` (images and PDFs from a link or base64), `brain_upsert`.
  - **Workflow prompts** (slash commands in Claude): `weekly-review` for every token; `plan-campaign`, `post-from-hook`, `repurpose-case-study` and `log-metrics` for read-and-write tokens.
- **Registry changes:** after changing `src/lib/schema/sections.ts`, run `npm run registry` in `second-brain-mcp/` so its field checks match.

### MCP token exchange (`mcp-auth` Edge Function)

`supabase/functions/mcp-auth/` swaps an MCP token for a short-lived session of the person who created it. It is the only code that uses the service role, and only through column-limited grants on `mcp_tokens`.
- **Request:** `POST /functions/v1/mcp-auth/exchange` with the publishable `apikey` header and `{ "token": "bmcp_…" }`.
- **Answer:** `{ access_token, expires_at, user_id, token_id, scope, prospects }`. An unknown, revoked or expired token gets `401`.
- **Session handling:**
  - The session is stored in the token's row, sealed with AES-GCM under a key derived from the token itself, so the database alone can't use it.
  - It is refreshed when under five minutes remain.
  - A new one is minted (magic-link hash, no email sent) only when the stored one can't be refreshed. A mint can invalidate a password-reset link the person has pending, because Auth keeps one such link per user.
  - Mints for the same person at the same moment (two new tokens used at once) invalidate each other's link, so a mint retries up to four times after a short random pause.
- **Deploy:** `npx supabase functions deploy mcp-auth --remote=llcywujnkajyceholvfl --use-api --yes`. `verify_jwt = false` in `supabase/config.toml`, because callers hold an MCP token rather than a user JWT. The function checks the publishable key itself.
- **Tests:** `docker run --rm -v "$PWD/supabase/functions:/fn" -w /fn denoland/deno deno test --allow-env tests/mcp-auth-test.ts`. The end-to-end flow is covered by `second-brain-mcp/test/live/token.test.ts`.

### Deploying and testing

- **Deploy (live since 2026-12-10):** `npx supabase functions deploy brain --remote=llcywujnkajyceholvfl --use-api --yes` with `SUPABASE_ACCESS_TOKEN` exported. The token must belong to the account that owns the project. `verify_jwt` stays on (`supabase/config.toml`), and `withSupabase({ auth: 'user' })` from `@supabase/server` also rejects API keys used in place of a user token.
- **Unit tests:** `deno test --allow-env supabase/functions/tests/brain-test.ts`. They cover validation, the `content_hash` match with Postgres, and the Gemini request format against a fake `fetch`.
- **Without a local Deno:** run the tests through Docker:
  ```sh
  docker run --rm -v "$PWD/supabase/functions:/fn" -w /fn denoland/deno deno test --allow-env tests/brain-test.ts
  ```
