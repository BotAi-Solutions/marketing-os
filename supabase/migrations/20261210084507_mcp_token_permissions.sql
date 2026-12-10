-- MCP token permissions: a token is read-only or read-and-write, chosen when it is created, and may separately see Prospects (personal contact data).

-- Existing tokens keep 'read'; nothing gains write access without its owner creating a new token.
alter table public.mcp_tokens drop constraint mcp_tokens_scope_check;
alter table public.mcp_tokens add constraint mcp_tokens_scope_check check (scope in ('read', 'write'));

-- Off by default: prospects hold names, emails and LinkedIn URLs, which then reach the AI app's provider.
alter table public.mcp_tokens add column include_prospects boolean not null default false;

-- Both are fixed at creation: users may set them on insert and read them, never update them.
grant insert (scope, include_prospects) on public.mcp_tokens to authenticated;
grant select (include_prospects) on public.mcp_tokens to authenticated, service_role;
