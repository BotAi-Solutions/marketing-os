-- Lets the mcp-auth Edge Function (service role) look up a token by its hash and keep its sealed session; nothing else.
-- New tables get no Data API grants, the service role's included, so these are explicit and column-limited.
grant select (id, user_id, token_hash, scope, expires_at, last_used_at, session_sealed, session_expires_at) on public.mcp_tokens to service_role;
grant update (last_used_at, session_sealed, session_expires_at) on public.mcp_tokens to service_role;
