-- MCP access tokens: personal, revocable tokens that let an MCP client (ChatGPT, Claude…) act as the user who created them, under that user's RLS.

-- Only a SHA-256 hash of each token is stored; the browser generates the token and shows it once.
-- The mcp-auth Edge Function (service role) swaps a token for a short-lived session of its user and caches that
-- session here, encrypted with a key derived from the token itself, so the database alone cannot use it.
create table public.mcp_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  token_prefix text not null check (token_prefix ~ '^bmcp_[A-Za-z0-9_-]{4}$'),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  -- Read-only until write tools exist; widening this needs a migration, so old tokens never gain writes silently.
  scope text not null default 'read' check (scope in ('read')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  last_used_at timestamptz,
  -- Service-role only (no grants below): AES-GCM sealed session JSON and its access-token expiry.
  session_sealed text,
  session_expires_at timestamptz,
  constraint mcp_tokens_expiry_check check (expires_at > created_at and expires_at <= created_at + interval '366 days')
);
create index mcp_tokens_user_id_idx on public.mcp_tokens (user_id);
alter table public.mcp_tokens enable row level security;

-- Explicit grants (new tables are not exposed to the Data API by default). Column lists keep the hash and the
-- sealed session away from users; the service role reads them through the Edge Function.
revoke all on public.mcp_tokens from anon, authenticated;
grant select (id, name, token_prefix, scope, created_at, expires_at, last_used_at) on public.mcp_tokens to authenticated;
grant insert (name, token_prefix, token_hash, expires_at) on public.mcp_tokens to authenticated;
grant delete on public.mcp_tokens to authenticated;

create policy "users see their own mcp tokens" on public.mcp_tokens
  for select to authenticated
  using (user_id = (select auth.uid()));

-- Only approved users (members of a project) create tokens, at most 10 each.
create policy "approved users create their own mcp tokens" on public.mcp_tokens
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.project_members pm where pm.user_id = (select auth.uid()))
    and (select count(*) from public.mcp_tokens t where t.user_id = (select auth.uid())) < 10
  );

create policy "users revoke their own mcp tokens" on public.mcp_tokens
  for delete to authenticated
  using (user_id = (select auth.uid()));
