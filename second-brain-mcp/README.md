# second-brain-mcp

An MCP server for the BotAI **Second Brain** and the **Marketing OS** records. It has two faces:

| Face | For | Acts as | Entry |
|---|---|---|---|
| **Local** (stdio) | AI coding sessions in a repo (Claude Code, Antigravity) | that repo's project bots | `src/index.ts` |
| **Remote** (Streamable HTTP) | ChatGPT, Claude and any MCP client, hosted on Vercel | the signed-in person, with their own access | `src/http.ts` → `api/mcp.js` |

It is the "one thin facade" from *Second Brain Native Company Architecture* v4.1, Phase 5. It lives in the botai-console repo (`second-brain-mcp/`) but is a separate npm package and Vercel project; nothing in the Vite app imports it.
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

The remote face serves MCP over Streamable HTTP at `/mcp`.
- Clients send a Supabase access token of a Marketing OS user: `Authorization: Bearer <token>`.
- `src/auth.ts` verifies the token against the project's signing keys (ES256, cached, so usually no network call). It also checks the issuer, `role`/`aud` = `authenticated`, and expiry.
- Every query, Storage and Edge Function call then runs with that token, so row-level security gives the caller exactly the projects and records they can see in the console.
- With one project, tools default to it. With several, the model passes `project`, and `list_projects` names the choices.

Other routes:
- `GET /health`: `{ ok, version }`.
- `GET /`: a short description.
- Anything else on `/mcp` without a valid token: `401` with a `WWW-Authenticate: Bearer` challenge.

### Run it locally

```bash
npm run serve            # http://127.0.0.1:8787/mcp (PORT and HOST change it)
```

Any MCP client can connect with a token header. For example, Claude Code reads a config file such as:

```json
{ "mcpServers": { "second-brain-remote": { "type": "http", "url": "http://127.0.0.1:8787/mcp", "headers": { "Authorization": "Bearer <access token>" } } } }
```

Access tokens last an hour. Until OAuth sign-in lands (Phase B), the bearer token has to be pasted by hand, so this mode is only for testing. ChatGPT needs Phase B.

### Host it on Vercel

This folder is a ready Vercel project, separate from the console's. `vercel.json` sets:
- framework "Other"
- build `npm run build`, which bundles `src/vercel.ts` into `dist/vercel.mjs`
- `public/` as the only static folder, so source files are never served
- region `bom1` (Mumbai, next to Supabase `ap-south-1`)
- rewrites so `/mcp`, `/health` and `/` reach `api/mcp.js`

Steps:
1. In Vercel, import the same GitHub repo (`BotAi-Solutions/marketing-os`) as a **new project** and set **Root Directory** to `second-brain-mcp`. The console's own Vercel project is unaffected: it only picks up an `api/` folder at its own root.
2. Set the environment variables:

   | Variable | Value |
   |---|---|
   | `SUPABASE_URL` | `https://llcywujnkajyceholvfl.supabase.co` |
   | `SUPABASE_PUBLISHABLE_KEY` | the publishable key, the same one the console uses. Never a secret key: the server refuses it. |
   | `CONSOLE_URL` | the console's public URL, so results link to records (optional) |

   Bot logins are **not** needed on Vercel.
3. Deploy, then check:
   - `GET https://<deployment>/health` returns `{"ok":true,...}`.
   - `POST https://<deployment>/mcp` without a token returns `401`.

The MCP URL to give clients is `https://<deployment>/mcp`.

### Remote roadmap

Each phase is built, tested and reviewed before the next.

| Phase | Scope | Status |
|---|---|---|
| A | HTTP endpoint with per-user bearer auth; read tools; Vercel packaging | done |
| B | OAuth sign-in for ChatGPT and Claude: Supabase OAuth 2.1 server, a consent page in the console, discovery metadata (`/.well-known/oauth-protected-resource`) | next |
| C | Writes: create, update (including status moves and links), delete with confirmation, `brain_upsert` | |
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
npm test            # unit tests: value checks, settings, registry snapshot, HTTP routing and auth refusals
npm run test:live   # live: stdio as both bots, HTTP with a bot's token, and the built Vercel bundle
```

`test:live` cleans up everything it creates.

Search is keyword-only until the `brain` function has a `GEMINI_API_KEY`. The tools work the same either way.
