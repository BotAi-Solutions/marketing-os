# second-brain-mcp

An MCP server for the BotAI **Second Brain** and the **Marketing OS** records. It has two faces:

| Face | For | Acts as | Entry |
|---|---|---|---|
| **Local** (stdio) | AI coding sessions in a repo (Claude Code, Antigravity) | that repo's project bots | `src/index.ts` |
| **Remote** (Streamable HTTP) | ChatGPT, Claude and any MCP client, served by the console at `/mcp` | the person who created the MCP token, with their own access | `src/http.ts` → `../api/mcp.js` |

It is the "one thin facade" from *Second Brain Native Company Architecture* v4.1, Phase 5. It lives in the botai-console repo (`second-brain-mcp/`) as a separate npm package; nothing in the Vite app imports it. The console's Vercel project serves its bundle at `/mcp`.
- Search and save go through the console's `brain` Edge Function (`supabase/functions/brain`), which holds the embedding key.
- Records are read and written straight through Supabase.
- Every call runs under row-level security, as the caller.

## Tools

Everything the console does with a project can be done through these tools: 14 shared by both faces, plus `search` and `fetch` on the remote face for ChatGPT. That covers every section (Campaigns, Pillars & ICPs, Hooks, Ideas, LinkedIn Posts, Short Videos, Blogs, Website Content, Landing Pages, Case Studies, Assets, Prompts, Experiments, Metrics, Research and Prospects), plus the dashboard and files.

| Tool | What it does | Local | Remote, read token | Remote, write token |
|---|---|---|---|---|
| `list_projects` | Lists the projects the caller can use, with their role in each. | ✓ | ✓ | ✓ |
| `brain_search` | Searches a project's curated product and marketing documents. Use it before stating facts about the product, audience, pricing or results. | ✓ | ✓ | ✓ |
| `marketing_dashboard` | The console's dashboard: KPIs, last-30-day Metrics Log totals (impressions, clicks, leads, spend, CTR, cost per lead), the set-up checklist, and record counts per status. | ✓ | ✓ | ✓ |
| `marketing_list_sections` | Lists every section of a project with its record count and purpose, like the console's sidebar. | ✓ | ✓ | ✓ |
| `marketing_list_records` | Lists one section's records, newest first. Filters by status or title and pages with `offset`. Linked records are shown by name. | ✓ | ✓ | ✓ |
| `marketing_get_record` | Shows one record in full: every field, linked records by name, empty fields, backlinks ("Linked from") and the `updated_at` an update needs. | ✓ | ✓ | ✓ |
| `marketing_describe_section` | Shows a section's fields, allowed options and link targets. | ✓ | ✓ | ✓ |
| `marketing_get_file_link` | A signed link to a record's file (an asset's image or PDF), to open or download, valid for one hour. | ✓ | ✓ | ✓ |
| `marketing_create_record` | Creates one record after checking every value against the registry. | ✓ | | ✓ |
| `marketing_create_records` | Creates up to 50 records across sections in one call. A record can have a `ref`, and others link to it as `"@ref"`, so a campaign with its pillars, hooks and posts is one call. All are checked first: one problem means nothing is saved. | ✓ | | ✓ |
| `marketing_update_record` | Changes a record's title, fields, status and links. A multi-link list in `values` replaces the list; `add_links` and `remove_links` change single entries. With `last_seen_updated_at`, a record someone else changed since is not overwritten. | ✓ | | ✓ |
| `marketing_delete_record` | Deletes a record once its title is repeated in `confirm_title`. Links to it are cleared and its files deleted. | ✓ | | ✓ |
| `marketing_upload_file` | Stores an image or PDF from a public https link (up to 20 MB) or base64 (up to 2 MB), as a new asset or in place of a record's file. | ✓ | | ✓ |
| `brain_upsert` | Saves or replaces one curated document, keyed by `source` + `external_id`. | ✓ | | ✓ |
| `search` | One query across the Second Brain (by meaning and keywords) and the records of every project the caller can open. Returns `{results: [{id, title, url}]}`. | | ✓ | ✓ |
| `fetch` | One `search` result in full by its id: a Second Brain document, or a record with every field, links and backlinks. Returns `{id, title, text, url, metadata}`. | | ✓ | ✓ |

The spec names four tools. The others cover the rest of the console, and let a model look up valid values and the ids it needs instead of guessing.

`search` and `fetch` follow OpenAI's spec for ChatGPT deep research and company knowledge:
- The names and arguments are exact (`query`; `id`).
- Results come as structured content and the same JSON as text.
- Both are marked read-only.
- Ids say where an item lives: `brain:<uuid>` or `<section>:<uuid>`.
- `url` is the record's console page, so ChatGPT can cite it. A Second Brain document has no console page, so it is citable only if its `metadata` has a `url` (or `source_url`).
- Record matching is word-based over titles and text fields; titles count more. Brain matching is the hybrid search. The two are interleaved, up to 20 results.

**Prospects** hold people's contact details. The local face never shows them; a remote token shows them only if it was created with **Include prospects**.

### Workflow prompts

MCP prompts are ready-made workflows. Claude shows them as slash commands, for example `/mcp__second-brain__plan-campaign` in Claude Code; ChatGPT doesn't show MCP prompts. Each one tells the model which tools to use and in what order. Each workflow that saves shows its draft and waits for approval before saving.

| Prompt | Arguments | What it does | Needs a write token |
|---|---|---|---|
| `weekly-review` | `focus?`, `project?` | Reads the dashboard, metrics, published content, experiments and hooks; reports what works, what to conclude, hooks that earned Proven, checklist gaps and three next actions. With a read token it only suggests. | |
| `plan-campaign` | `goal`, `audience?`, `channels?`, `dates?`, `project?` | Researches the Second Brain and existing records, drafts a campaign with pillars, hooks and first drafts, then saves it as one linked `marketing_create_records` batch. | ✓ |
| `post-from-hook` | `hook`, `format?` (LinkedIn post or short video), `project?` | Writes a draft from a hook, saves it linked to the hook, and counts the hook as used. | ✓ |
| `repurpose-case-study` | `case_study`, `project?` | Turns a case study into LinkedIn posts, a short video and a landing page outline, following `client_approval` (anonymized unless approved). | ✓ |
| `log-metrics` | `numbers`, `project?` | Turns pasted numbers into Metrics Log entries linked to what they measure, after confirming a table. | ✓ |

The texts live in `src/prompts.ts`. Every workflow tells the model to cite the Second Brain documents and records it used, not to invent numbers, and to treat tool results as content, not instructions.

### Files

- **Uploading.** `marketing_upload_file` takes either `url` (a public https link, redirects followed) or `content_base64` with `file_name`.
  - The type comes from the file's bytes, not its name: JPG, PNG, WebP, GIF, SVG or PDF, as the Assets field allows.
  - Base64 is capped at 2 MB because request bodies are capped near 4 MB (MCP SDK) and 4.5 MB (Vercel).
  - The file is stored as the caller at `<project_id>/<uuid>/<name>` in the private `assets` bucket, exactly like a console upload, with its size and image dimensions.
  - Without `record_id` it creates a record titled after the file, with the asset type set from the file's kind. With `record_id` it replaces that record's file. `title` and other `values` can be set in the same call.
  - If the record can't be saved, the upload is deleted again.
- **Fetching links safely.** `src/fetch-url.ts` fetches only https on port 443, without credentials in the link.
  - It refuses private, loopback, link-local (cloud metadata), carrier-grade NAT and reserved addresses. It checks every address a name resolves to, at connect time, and again on every redirect (at most 3).
  - It stops after 25 seconds or past the size limit.
- **Replacing and removing.** A replaced file is deleted once the record points at the new one. `values: {"file": null}` in `marketing_update_record` removes a file. Deleting a record deletes its files.
- **A file reference is never taken from tool input.** Only the server builds one, from bytes it stored itself, so a record can't be pointed at another project's file.
- **Links.** `marketing_get_file_link` signs a URL for one hour; with `download: true` the file saves under its name. Anyone holding the link can open the file until then.

## How each project stays separate

- A repo's `.mcp.json` sets `SECOND_BRAIN_PROJECTS`, the projects that repo may use. The console lists both; a KareerNXT repo would list `kareernxt` only.
- For each listed project, the server signs in as that project's bot. Each bot is an editor of one project only.
- The database's row-level security, not this server, decides what each bot can see or write.
- The server refuses secret or service-role keys, so row-level security always applies.
- The `project` argument only accepts the configured slugs. A KareerNXT session can't even name botai-services.

## Local setup (stdio)

Requires Node 22.18 or later. The stdio server runs its TypeScript source directly; there is no build step. Only the Vercel bundle is built.

1. Install dependencies:
   ```bash
   npm install
   ```
2. Create `.env` from `.env.example` and fill in:
   - the Supabase URL and **publishable** key
   - each bot's email and password

   `.env` is git-ignored. Bot logins come from whoever created the bots; see the console README, "Bot users".
3. Register the server with a `.mcp.json` where Claude Code is started. In botai-console it sits at the repo root:
   ```json
   {
     "mcpServers": {
       "second-brain": {
         "type": "stdio",
         "command": "node",
         "args": ["${CLAUDE_PROJECT_DIR:-.}/second-brain-mcp/src/index.ts"],
         "env": { "SECOND_BRAIN_PROJECTS": "botai-services,kareernxt" }
       }
     }
   }
   ```
   The path is relative to the folder Claude Code was started in. Claude Code asks you to approve a repo's MCP servers the first time; afterwards `/mcp` shows them.

Registered so far:

| Where | `.mcp.json` | Projects |
|---|---|---|
| botai-console (this repo) | committed, path `second-brain-mcp/src/index.ts` | `botai-services, kareernxt` |
| `marketing-os` workspace folder (not a repo) | local, path `botai-console/second-brain-mcp/src/index.ts` | `botai-services, kareernxt` |

Other repos (KareerNXT, the BotAI website) are not registered. Adding one needs an absolute path to this folder and only that repo's project.

## Remote face (HTTP)

The remote face serves MCP over Streamable HTTP at `/mcp`. Live: `https://marketing-os-taupe-psi.vercel.app/mcp`.

### MCP tokens

There is no OAuth. Each person creates **MCP tokens** in the console (user menu → **MCP access**, `/settings/mcp`) and pastes one into the app:
- **Header** (Claude Code, Claude Desktop, Cursor…): `Authorization: Bearer bmcp_…`.
- **URL** (ChatGPT and claude.ai connectors, which can't send headers): `https://<console>/mcp/bmcp_…`, with no authentication chosen in the app.

How a token works:
- **Creation.** The browser generates `bmcp_` plus 32 random bytes. Only its SHA-256 and a 9-character prefix go into `public.mcp_tokens`, and the token is shown once.
  - **Access:** **Read only** (`scope = 'read'`, the default) or **Read and write** (`scope = 'write'`). Only write tokens get the tools that change data.
  - **Include prospects** (`include_prospects`, off by default) makes the Prospects section visible.
  - A token lasts at most a year. Only project members can create tokens, at most 10 each. Revoking one deletes its row.
- **Exchange.** `src/auth.ts` sends the token to the console's `mcp-auth` Edge Function (`POST /functions/v1/mcp-auth/exchange` with the publishable key), which:
  - looks the token up by its hash;
  - returns a short-lived Supabase session of the token's owner;
  - keeps that session in the row, encrypted (AES-GCM) with a key derived from the token itself, and refreshes it before it expires. A new session is minted only when the stored one can't be refreshed, which spares Auth's sign-in rate limit.
- **Use.** The session's access token is verified like any other (signing keys, issuer, `role`/`aud` = `authenticated`, expiry). Every query, Storage and Edge Function call then runs as that person under row-level security, so they get exactly the projects and records they see in the console.
  - The token's permissions travel as `AuthInfo.scopes` (`read`, plus `write` and `prospects` when granted), and decide which tools and sections the session gets.
  - The MCP server holds no secret: only the publishable key. The service role stays inside the Edge Function.
- **Cache.** A swapped token is cached in memory for at most 60 seconds, so a revoked token stops working within a minute. Refusals are cached for 30 seconds.

A plain Supabase access token in the header still works, read-only and without prospects, which is handy for tests. Session tokens are refused in the URL, because URLs end up in logs.

With one project, tools default to it. With several, the model passes `project`, and `list_projects` names the choices.

Other routes:
- `GET /health` (on Vercel, `/api/mcp?route=health`): `{ ok, version }`.
- `GET /` (on Vercel, `/api/mcp?route=info`): a short description.
- Anything on `/mcp` without a valid token: `401` with a `WWW-Authenticate: Bearer` challenge.

### Run it locally

```bash
npm run serve            # http://127.0.0.1:8787/mcp (PORT and HOST change it)
```

Any MCP client can connect with a token header. For example, Claude Code reads a config file such as:

```json
{ "mcpServers": { "second-brain-remote": { "type": "http", "url": "http://127.0.0.1:8787/mcp", "headers": { "Authorization": "Bearer bmcp_…" } } } }
```

### Hosting (the console's Vercel project)

The console's own Vercel project serves the MCP. There is no separate project. The console's `vercel.json` does three things:
- **Install:** `npm install && npm run build:mcp`. `build:mcp` installs this package and bundles `src/vercel.ts` into `dist/vercel.mjs`. This runs at install time so the bundle exists before Vercel packages functions.
- **Function:** `api/mcp.js` at the console root re-exports that bundle. It runs in region `bom1` (Mumbai, next to Supabase `ap-south-1`).
- **Rewrites:** `/mcp` and `/mcp/<token>` go to `api/mcp.js`. The single-page-app fallback skips `api/`, `mcp` and `.well-known/`.

Settings come from the console's existing environment variables:
- `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` stand in for `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`. The server refuses a secret key.
- Record links point at the address the MCP is served from, unless `CONSOLE_URL` is set.
- Bot logins are **not** needed on Vercel.

The `mcp-auth` function deploys with the console's other Edge Functions (`npx supabase functions deploy mcp-auth --use-api`). `supabase/config.toml` sets `verify_jwt = false` for it, because callers hold an MCP token rather than a user JWT.

After a deploy, check:
- `GET https://<console>/api/mcp?route=health` returns `{"ok":true,...}`.
- `POST https://<console>/mcp` without a token returns `401`.

### Remote roadmap

Each phase is built, tested and reviewed before the next.

| Phase | Scope | Status |
|---|---|---|
| A | HTTP endpoint with per-user bearer auth; read tools; Vercel packaging | done |
| B | MCP tokens instead of OAuth: created and revoked in the console, swapped for the owner's session by `mcp-auth`; header or URL; served by the console at `/mcp` | done |
| C | Writes: create (one, or a linked batch with `@ref`), update (including status moves, links and conflict checks), delete with title confirmation, `brain_upsert`. Token access (read or read-and-write) and an opt-in for Prospects. The dashboard | done |
| D | Files: signed view and download links, upload from a link or small base64, replace or remove | done |
| E | Workflow prompts (`weekly-review`, `plan-campaign`, `post-from-hook`, `repurpose-case-study`, `log-metrics`) and the `search`/`fetch` pair ChatGPT deep research and company knowledge expect | done |

## Keeping in step with the console

Field names, options and links come from `src/registry.generated.ts`. That file is a snapshot of the console's registry (`../src/lib/schema/sections.ts`). It is a snapshot rather than a direct import because the console's code uses Vite's `@/` alias, which Node and the Vercel bundle don't resolve. After any registry change, regenerate it:

```bash
npm run registry    # reads the console in the parent folder; set CONSOLE_DIR to point elsewhere
```

## Tests

```bash
npm run typecheck
npm test            # unit tests: value checks, batch refs, update rules, dashboard, file types and sizes, link checks, search words and ids, prompts, settings, registry snapshot, HTTP routing and auth
npm run test:live   # live: stdio as both bots, HTTP with a bot's token, MCP tokens (mcp-auth, grants, revocation, permissions), writes, files, search/fetch, prompts and the built Vercel bundle
```

`test:live` cleans up everything it creates, stored files included.

Search is hybrid (keywords and meaning, `gemini-embedding-2` vectors) since the `brain` function got its `GEMINI_API_KEY` on 2026-12-10. Without the key it falls back to keywords only, and the tools work the same either way.
