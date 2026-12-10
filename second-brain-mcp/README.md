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

| Tool | What it does | Local | Remote |
|---|---|---|---|
| `list_projects` | Lists the projects the caller can use, with their role in each. | ✓ | ✓ |
| `brain_search` | Searches a project's curated product and marketing documents. Use it before stating facts about the product, audience, pricing or results. | ✓ | ✓ |
| `marketing_list_sections` | Lists every section of a project with its record count and purpose, like the console's sidebar. | ✓ | ✓ |
| `marketing_list_records` | Lists one section's records, newest first. Filters by status or title and pages with `offset`. Linked records are shown by name. | ✓ | ✓ |
| `marketing_get_record` | Shows one record in full: every field, linked records by name, empty fields, and backlinks ("Linked from"). | ✓ | ✓ |
| `marketing_describe_section` | Shows a section's fields, allowed options and link targets. | ✓ | ✓ |
| `brain_upsert` | Saves or replaces one curated document, keyed by `source` + `external_id`. | ✓ | Phase C |
| `marketing_create_record` | Creates a record, such as a hook, idea or post draft, after checking every value against the registry. | ✓ | Phase C |

The spec names four tools. The read-only extras let a model look up valid values, and the ids it needs, instead of guessing.

**Not included yet:** editing or deleting records, and files. See "Remote roadmap" below.

**Never included:** the **Prospects** section, which holds people's contact details.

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
  - A token is read-only (`scope = 'read'`) and lasts at most a year.
  - Only project members can create tokens, at most 10 each. Revoking one deletes its row.
- **Exchange.** `src/auth.ts` sends the token to the console's `mcp-auth` Edge Function (`POST /functions/v1/mcp-auth/exchange` with the publishable key), which:
  - looks the token up by its hash;
  - returns a short-lived Supabase session of the token's owner;
  - keeps that session in the row, encrypted (AES-GCM) with a key derived from the token itself, and refreshes it before it expires. A new session is minted only when the stored one can't be refreshed, which spares Auth's sign-in rate limit.
- **Use.** The session's access token is verified like any other (signing keys, issuer, `role`/`aud` = `authenticated`, expiry). Every query, Storage and Edge Function call then runs as that person under row-level security, so they get exactly the projects and records they see in the console.
  - The MCP server holds no secret: only the publishable key. The service role stays inside the Edge Function.
- **Cache.** A swapped token is cached in memory for at most 60 seconds, so a revoked token stops working within a minute. Refusals are cached for 30 seconds.

A plain Supabase access token in the header still works, which is handy for tests. Session tokens are refused in the URL, because URLs end up in logs.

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
| C | Writes: create, update (including status moves and links), delete with confirmation, `brain_upsert`. Needs a `write` token scope | next |
| D | Files: signed view and download links, upload from a URL or small base64 (Vercel caps request bodies at 4.5 MB), replace or remove | |
| E | Dashboard (KPIs, last-30-day metrics, fill checklist, status bars), prompts, and the `search`/`fetch` pair ChatGPT deep research expects | |

## Keeping in step with the console

Field names, options and links come from `src/registry.generated.ts`. That file is a snapshot of the console's registry (`../src/lib/schema/sections.ts`). It is a snapshot rather than a direct import because the console's code uses Vite's `@/` alias, which Node and the Vercel bundle don't resolve. After any registry change, regenerate it:

```bash
npm run registry    # reads the console in the parent folder; set CONSOLE_DIR to point elsewhere
```

## Tests

```bash
npm run typecheck
npm test            # unit tests: value checks, settings, registry snapshot, HTTP routing, token handling and auth refusals
npm run test:live   # live: stdio as both bots, HTTP with a bot's token, MCP tokens (mcp-auth, grants, revocation), and the built Vercel bundle
```

`test:live` cleans up everything it creates.

Search is keyword-only until the `brain` function has a `GEMINI_API_KEY`. The tools work the same either way.
