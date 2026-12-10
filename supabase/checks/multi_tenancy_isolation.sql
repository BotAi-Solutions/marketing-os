-- Tenant-isolation checks for project-scoped tables, the Second Brain and asset files; run with psql inside begin … rollback so nothing persists.

-- Three throwaway users: A belongs to botai-services, B to kareernxt, C to nothing.
insert into auth.users (id, email, aud, role, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('aaaaaaaa-0000-4000-8000-000000000001', 'tenant-a@test.invalid', 'authenticated', 'authenticated', '{}', '{}', now(), now()),
       ('bbbbbbbb-0000-4000-8000-000000000002', 'tenant-b@test.invalid', 'authenticated', 'authenticated', '{}', '{}', now(), now()),
       ('cccccccc-0000-4000-8000-000000000003', 'no-project@test.invalid', 'authenticated', 'authenticated', '{}', '{}', now(), now());
insert into public.project_members (project_id, user_id)
select id, 'aaaaaaaa-0000-4000-8000-000000000001'::uuid from public.projects where slug = 'botai-services'
union all
select id, 'bbbbbbbb-0000-4000-8000-000000000002'::uuid from public.projects where slug = 'kareernxt';

-- One campaign, hook and pillar per project, written as the table owner (bypasses RLS).
insert into public.campaigns (project_id, title) select id, 'Campaign of ' || slug from public.projects where slug in ('botai-services', 'kareernxt');
insert into public.hooks (project_id, title) select id, 'Hook of ' || slug from public.projects where slug in ('botai-services', 'kareernxt');
insert into public.pillars_icps (project_id, title) select id, 'Pillar of ' || slug from public.projects where slug in ('botai-services', 'kareernxt');
insert into public.short_videos (project_id, title) select id, 'Video of ' || slug from public.projects where slug in ('botai-services', 'kareernxt');
insert into public.brain_documents (project_id, source, doc_type, external_id, title, content)
select id, 'marketing', 'hook', 'hooks:check', 'Brain hook of ' || slug, 'Shared keyword tenantprobe for ' || slug from public.projects where slug in ('botai-services', 'kareernxt');
insert into storage.objects (bucket_id, name) select 'assets', id::text || '/check/seed.png' from public.projects where slug in ('botai-services', 'kareernxt');

-- The kareernxt id, captured while RLS is off, so A can aim at a project it cannot see.
select set_config('check.kareer', (select id::text from public.projects where slug = 'kareernxt'), false);

-- Database-level guarantees that hold even for someone in both projects.
do $$
declare
  botai uuid := (select id from public.projects where slug = 'botai-services');
  kareer uuid := (select id from public.projects where slug = 'kareernxt');
  botai_campaign uuid := (select id from public.campaigns where project_id = botai);
  botai_hook uuid := (select id from public.hooks where project_id = botai);
  kareer_pillar uuid := (select id from public.pillars_icps where project_id = kareer);
  post uuid;
begin
  begin
    insert into public.linkedin_posts (project_id, title, campaign_id) values (kareer, 'cross-project', botai_campaign);
    raise exception 'FAIL: a kareernxt post linked to a botai-services campaign';
  exception when foreign_key_violation then raise notice 'PASS single relation cannot cross projects';
  end;

  begin
    insert into public.short_videos (project_id, title, hook_id) values (kareer, 'cross-project video', botai_hook);
    raise exception 'FAIL: a kareernxt video used a botai-services hook';
  exception when foreign_key_violation then raise notice 'PASS short video cannot use another project''s hook';
  end;

  begin
    insert into public.hooks_pillars (project_id, hooks_id, pillars_icps_id) values (botai, botai_hook, kareer_pillar);
    raise exception 'FAIL: a junction row joined records from two projects';
  exception when foreign_key_violation then raise notice 'PASS junction row cannot cross projects';
  end;

  begin
    insert into public.assets (project_id, title, file)
    values (kareer, 'wrong folder', jsonb_build_object('path', botai::text || '/x/a.png', 'name', 'a.png', 'type', 'image/png', 'size', 1));
    raise exception 'FAIL: a kareernxt asset pointed at a botai-services file';
  exception when check_violation then raise notice 'PASS an asset''s file must sit in its own project folder';
  end;

  insert into public.linkedin_posts (project_id, title, campaign_id) values (botai, 'same-project', botai_campaign) returning id into post;
  delete from public.campaigns where id = botai_campaign;
  if (select campaign_id is null and project_id = botai from public.linkedin_posts where id = post) then
    raise notice 'PASS deleting a target clears only the link column';
  else
    raise exception 'FAIL: on delete set null touched project_id or kept the link';
  end if;
end $$;

-- Row-level security as user A (botai-services only).
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
do $$
declare
  kareer uuid := (select id from public.projects where slug = 'kareernxt');
  botai_folder text := (select id::text from public.projects where slug = 'botai-services');
  n int;
begin
  if (select array_agg(slug) from public.projects) = array['botai-services'] then raise notice 'PASS A sees only botai-services';
  else raise exception 'FAIL: A sees projects %', (select array_agg(slug) from public.projects); end if;

  if (select count(*) from public.hooks) = 1 and (select title from public.hooks) = 'Hook of botai-services' then raise notice 'PASS A reads only its own rows';
  else raise exception 'FAIL: A reads % hooks', (select count(*) from public.hooks); end if;

  if (select array_agg(title) from public.short_videos) = array['Video of botai-services'] then raise notice 'PASS A reads only its own short videos';
  else raise exception 'FAIL: A reads videos %', (select array_agg(title) from public.short_videos); end if;

  if kareer is null then raise notice 'PASS A cannot even look up the kareernxt id'; end if;

  begin
    insert into public.hooks (project_id, title) select id, 'sneaky' from public.projects where slug = 'kareernxt';
    if not found then raise notice 'PASS A cannot target a project it cannot see';
    else raise exception 'FAIL: A inserted into kareernxt'; end if;
  end;

  begin
    insert into public.hooks (project_id, title) values ('00000000-0000-0000-0000-000000000000', 'guess');
    raise exception 'FAIL: A wrote a row for a project it is not in';
  exception when insufficient_privilege then raise notice 'PASS A cannot write outside its project (RLS)';
  end;

  insert into public.hooks (project_id, title) select id, 'A writes here' from public.projects where slug = 'botai-services';
  raise notice 'PASS A can write in its own project';

  if (select array_agg(title) from public.brain_documents) = array['Brain hook of botai-services'] then raise notice 'PASS A reads only its own brain documents';
  else raise exception 'FAIL: A reads brain documents %', (select array_agg(title) from public.brain_documents); end if;

  if (select count(*) from public.hybrid_search_brain((select p.id from public.projects p where p.slug = 'botai-services'), 'tenantprobe')) = 1
     and (select count(*) from public.hybrid_search_brain(current_setting('check.kareer')::uuid, 'tenantprobe')) = 0 then
    raise notice 'PASS A''s brain search sees only its own project';
  else raise exception 'FAIL: A''s brain search crossed projects'; end if;

  begin
    insert into public.brain_documents (project_id, source, doc_type, external_id, title, content)
    values (current_setting('check.kareer')::uuid, 'marketing', 'hook', 'hooks:sneaky', 'sneaky', 'sneaky');
    raise exception 'FAIL: A wrote a brain document into kareernxt';
  exception when insufficient_privilege then raise notice 'PASS A cannot write brain documents outside its project';
  end;

  if (select array_agg(name) from storage.objects where bucket_id = 'assets') = array[botai_folder || '/check/seed.png'] then raise notice 'PASS A lists only its own project''s files';
  else raise exception 'FAIL: A lists files %', (select array_agg(name) from storage.objects where bucket_id = 'assets'); end if;

  insert into storage.objects (bucket_id, name, owner_id) values ('assets', botai_folder || '/check/a.png', auth.uid()::text);
  raise notice 'PASS A can upload into its own project folder';

  begin
    insert into storage.objects (bucket_id, name) values ('assets', current_setting('check.kareer') || '/check/sneaky.png');
    raise exception 'FAIL: A uploaded into the kareernxt folder';
  exception when insufficient_privilege then raise notice 'PASS A cannot upload into another project''s folder';
  end;

  begin
    insert into storage.objects (bucket_id, name) values ('assets', 'loose.png');
    raise exception 'FAIL: A uploaded outside any project folder';
  exception when insufficient_privilege then raise notice 'PASS A cannot upload outside a project folder';
  end;

  update storage.objects set user_metadata = '{"x":1}' where bucket_id = 'assets';
  get diagnostics n = row_count;
  if n = 0 then raise notice 'PASS A cannot overwrite stored files';
  else raise exception 'FAIL: A updated % stored files', n; end if;

  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.objects where bucket_id = 'assets' and name = current_setting('check.kareer') || '/check/seed.png';
  get diagnostics n = row_count;
  if n = 0 then raise notice 'PASS A cannot delete another project''s files';
  else raise exception 'FAIL: A deleted a kareernxt file'; end if;
  delete from storage.objects where bucket_id = 'assets' and name = botai_folder || '/check/a.png';
  get diagnostics n = row_count;
  perform set_config('storage.allow_delete_query', 'false', true);
  if n = 1 then raise notice 'PASS A can delete its own project''s files';
  else raise exception 'FAIL: A could not delete its own file'; end if;

  begin
    insert into public.project_members (project_id, user_id) select id, 'aaaaaaaa-0000-4000-8000-000000000001'::uuid from public.projects;
    raise exception 'FAIL: A granted itself a membership';
  exception when insufficient_privilege then raise notice 'PASS A cannot add memberships';
  end;
end $$;
reset role;

-- Row-level security as user B (kareernxt only) and C (no project).
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-000000000002","role":"authenticated"}', true);
do $$
begin
  if (select array_agg(title) from public.hooks) = array['Hook of kareernxt'] then raise notice 'PASS B reads only kareernxt rows';
  else raise exception 'FAIL: B reads %', (select array_agg(title) from public.hooks); end if;

  if (select array_agg(title) from public.hybrid_search_brain(current_setting('check.kareer')::uuid, 'tenantprobe')) = array['Brain hook of kareernxt'] then
    raise notice 'PASS B''s brain search finds only kareernxt documents';
  else raise exception 'FAIL: B''s brain search returned %', (select array_agg(title) from public.hybrid_search_brain(current_setting('check.kareer')::uuid, 'tenantprobe')); end if;

  if (select array_agg(name) from storage.objects where bucket_id = 'assets') = array[current_setting('check.kareer') || '/check/seed.png'] then
    raise notice 'PASS B lists only kareernxt files';
  else raise exception 'FAIL: B lists files %', (select array_agg(name) from storage.objects where bucket_id = 'assets'); end if;
end $$;
select set_config('request.jwt.claims', '{"sub":"cccccccc-0000-4000-8000-000000000003","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.projects) = 0 and (select count(*) from public.hooks) = 0 and (select count(*) from storage.objects) = 0 then
    raise notice 'PASS C (no project) sees nothing, files included';
  else raise exception 'FAIL: C sees data'; end if;
end $$;
reset role;
