-- Behaviour checks for brain_documents and hybrid_search_brain; run with psql inside begin … rollback so nothing persists.

-- A 768-dimension vector pointing along axis k, so test similarity is exact: same axis = distance 0, other axes = distance 1.
create function pg_temp.axis(k integer) returns extensions.vector language sql immutable as $$
  select array_agg(case when i = k then 1 else 0 end order by i)::real[]::extensions.vector(768) from generate_series(1, 768) i
$$;

-- One member of botai-services and three documents: two embedded marketing docs and one product doc not yet embedded.
insert into auth.users (id, email, aud, role, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('dddddddd-0000-4000-8000-000000000004', 'brain-member@test.invalid', 'authenticated', 'authenticated', '{}', '{}', now(), now());
insert into public.project_members (project_id, user_id)
select id, 'dddddddd-0000-4000-8000-000000000004'::uuid from public.projects where slug = 'botai-services';
insert into public.brain_documents (project_id, source, doc_type, external_id, title, content, embedding, embedding_model)
select p.id, d.source, d.doc_type, d.external_id, d.title, d.content, d.embedding, d.model
from public.projects p,
  (values
    ('marketing', 'hook', 'check:m1', 'Hook: legacy rewrite in 11 weeks', 'A COBOL migration hook for CTOs at regional banks.', pg_temp.axis(1), 'gemini-embedding-2'),
    ('marketing', 'case_study', 'check:m2', 'Case study: core banking migration', 'We moved a 20-year-old ledger off the mainframe.', pg_temp.axis(2), 'gemini-embedding-2'),
    ('product', 'feature_brief', 'check:p1', 'Feature brief: support agents', 'Voice and chat agents that answer tier-one tickets.', null, null)
  ) as d (source, doc_type, external_id, title, content, embedding, model)
where p.slug = 'botai-services';
select set_config('check.botai', (select id::text from public.projects where slug = 'botai-services'), false);

-- Table rules, written as the owner.
do $$
declare
  botai uuid := current_setting('check.botai')::uuid;
begin
  begin
    insert into public.brain_documents (project_id, source, doc_type, external_id, title, content) values (botai, 'product', 'hook', 'check:bad', 't', 'c');
    raise exception 'FAIL: a product document was typed as a marketing hook';
  exception when check_violation then raise notice 'PASS source and doc_type must agree';
  end;

  begin
    insert into public.brain_documents (project_id, source, doc_type, external_id, title, content, embedding)
    values (botai, 'marketing', 'hook', 'check:nomodel', 't', 'c', pg_temp.axis(9));
    raise exception 'FAIL: a vector was stored without its model name';
  exception when check_violation then raise notice 'PASS every vector records its model';
  end;

  begin
    insert into public.brain_documents (project_id, source, doc_type, external_id, title, content) values (botai, 'marketing', 'hook', 'check:m1', 't', 'c');
    raise exception 'FAIL: the same external_id was stored twice';
  exception when unique_violation then raise notice 'PASS external_id is unique per project and source';
  end;

  begin
    insert into public.brain_documents (project_id, source, doc_type, external_id, title, content) values (botai, 'marketing', 'hook', 'check:blank', '  ', 'c');
    raise exception 'FAIL: a blank title was accepted';
  exception when check_violation then raise notice 'PASS blank title or content is rejected';
  end;
end $$;

-- Search and edits as the botai-services member.
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"dddddddd-0000-4000-8000-000000000004","role":"authenticated"}', true);
do $$
declare
  botai uuid := current_setting('check.botai')::uuid;
  r record;
begin
  if (select array_agg(external_id order by score desc) from public.hybrid_search_brain(botai, 'migration')) = array['check:m2', 'check:m1'] then
    raise notice 'PASS keyword-only search ranks a title match above a body match';
  else raise exception 'FAIL: keyword order %', (select array_agg(external_id order by score desc) from public.hybrid_search_brain(botai, 'migration')); end if;

  if (select array_agg(external_id) from public.hybrid_search_brain(botai, 'agents')) = array['check:p1'] then
    raise notice 'PASS a document without a vector is still found by keywords';
  else raise exception 'FAIL: unembedded document not found'; end if;

  if (select count(*) from public.hybrid_search_brain(botai, 'Which of our agents could handle a migration?')) = 3 then
    raise notice 'PASS a natural-language question matches documents holding any of its words';
  else raise exception 'FAIL: question matched % documents', (select count(*) from public.hybrid_search_brain(botai, 'Which of our agents could handle a migration?')); end if;

  perform public.hybrid_search_brain(botai, E'O''Reilly \\ C++ R&D "quoted" -minus | & ! ( ) :* <-> करियर गाइड');
  perform public.hybrid_search_brain(botai, 'the and of');
  raise notice 'PASS punctuation, operators, Devanagari and stop-word-only queries do not break the search';

  if (select array_agg(external_id order by score desc) from public.hybrid_search_brain(botai, 'zzqx nothing matches', pg_temp.axis(2))) = array['check:m2', 'check:m1']
     and (select bool_and(full_text_rank is null) from public.hybrid_search_brain(botai, 'zzqx nothing matches', pg_temp.axis(2))) then
    raise notice 'PASS vector-only search ranks by cosine similarity and skips unembedded documents';
  else raise exception 'FAIL: vector order %', (select array_agg(external_id order by score desc) from public.hybrid_search_brain(botai, 'zzqx nothing matches', pg_temp.axis(2))); end if;

  select * into r from public.hybrid_search_brain(botai, 'ledger', pg_temp.axis(2)) limit 1;
  if r.external_id = 'check:m2' and r.full_text_rank = 1 and r.semantic_rank = 1 and abs(r.score - 2.0 / 51) < 1e-12
     and (select abs(score - 1.0 / 52) < 1e-12 and full_text_rank is null and semantic_rank = 2
          from public.hybrid_search_brain(botai, 'ledger', pg_temp.axis(2)) where external_id = 'check:m1') then
    raise notice 'PASS fusion adds 1/(50+rank) per leg, so a document both legs found wins';
  else raise exception 'FAIL: fusion top % ranks %/% score %', r.external_id, r.full_text_rank, r.semantic_rank, r.score; end if;

  if (select array_agg(external_id) from public.hybrid_search_brain(botai, 'agents migration', pg_temp.axis(1), filter_source => 'product')) = array['check:p1']
     and (select array_agg(external_id) from public.hybrid_search_brain(botai, 'zzqx', pg_temp.axis(2), filter_doc_types => array['hook'])) = array['check:m1'] then
    raise notice 'PASS source and doc_type filters apply to both legs';
  else raise exception 'FAIL: filters leaked'; end if;

  if (select count(*) from public.hybrid_search_brain(botai, 'zzqx', pg_temp.axis(1), match_count => 1)) = 1
     and (select count(*) from public.hybrid_search_brain(botai, 'zzqx', pg_temp.axis(1), match_count => 0)) = 1
     and (select count(*) from public.hybrid_search_brain(botai, '', null)) = 0 then
    raise notice 'PASS match_count is clamped and an empty query returns nothing';
  else raise exception 'FAIL: match_count or empty query'; end if;

  update public.brain_documents set metadata = '{"note": "metadata only"}' where project_id = botai and external_id = 'check:m2';
  if (select embedding is not null from public.brain_documents where external_id = 'check:m2') then raise notice 'PASS a metadata edit keeps the vector';
  else raise exception 'FAIL: metadata edit dropped the vector'; end if;

  update public.brain_documents set content = content || ' Now on cloud.' where project_id = botai and external_id = 'check:m2';
  if (select embedding is null and embedding_model is null from public.brain_documents where external_id = 'check:m2') then raise notice 'PASS a text edit without a new vector drops the stale one';
  else raise exception 'FAIL: stale vector kept after a text edit'; end if;

  update public.brain_documents set content = content || ' Again.', embedding = pg_temp.axis(3), embedding_model = 'gemini-embedding-2'
  where project_id = botai and external_id = 'check:m2';
  if (select embedding is not null and content_hash = md5(title || E'\n' || content) from public.brain_documents where external_id = 'check:m2') then
    raise notice 'PASS a text edit with its new vector keeps it, and content_hash tracks the text';
  else raise exception 'FAIL: fresh vector dropped or hash stale'; end if;
end $$;
reset role;

-- Signed-out callers reach neither the table nor the search.
set role anon;
do $$
begin
  begin
    perform public.hybrid_search_brain(current_setting('check.botai')::uuid, 'migration');
    raise exception 'FAIL: anon ran hybrid_search_brain';
  exception when insufficient_privilege then raise notice 'PASS anon cannot run the search';
  end;
  begin
    perform 1 from public.brain_documents;
    raise exception 'FAIL: anon read brain_documents';
  exception when insufficient_privilege then raise notice 'PASS anon cannot read brain_documents';
  end;
end $$;
reset role;
