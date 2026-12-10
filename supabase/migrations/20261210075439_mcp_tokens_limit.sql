-- Moves the 10-tokens-per-user cap out of the mcp_tokens insert policy (a policy cannot query its own table: infinite recursion) into a trigger.

drop policy "approved users create their own mcp tokens" on public.mcp_tokens;

-- Only approved users (members of a project) create tokens; the count cap is enforced by the trigger below.
create policy "approved users create their own mcp tokens" on public.mcp_tokens
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.project_members pm where pm.user_id = (select auth.uid()))
  );

-- Security definer because users may not read mcp_tokens.user_id; a trigger function cannot be called over the API,
-- and EXECUTE is revoked anyway. The advisory lock serialises one user's concurrent inserts so the cap holds.
create function public.mcp_tokens_enforce_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('mcp_tokens:' || new.user_id::text, 0));
  if (select count(*) from public.mcp_tokens where user_id = new.user_id) >= 10 then
    raise exception 'You already have 10 MCP tokens. Revoke one before creating another.'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke execute on function public.mcp_tokens_enforce_limit() from public, anon, authenticated;

create trigger mcp_tokens_enforce_limit
  before insert on public.mcp_tokens
  for each row execute function public.mcp_tokens_enforce_limit();
