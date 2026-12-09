-- Second Brain: brain_documents (curated product and marketing context per project) and hybrid_search_brain (pgvector + full-text, fused by Reciprocal Rank Fusion).

-- Vectors are gemini-embedding-2 at 768 dimensions, written by the `brain` Edge Function; rows without one are still found by full-text search.

create extension if not exists vector with schema extensions;

create table public.brain_documents (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  source text not null check (source in ('product', 'marketing')),
  doc_type text not null,
  -- Idempotent key from the sync side, e.g. 'feature:compare-cards' or 'hooks:<uuid>'.
  external_id text not null check (btrim(external_id) <> ''),
  title text not null check (btrim(title) <> ''),
  content text not null check (btrim(content) <> ''),
  fts tsvector generated always as (
    setweight(to_tsvector('english', title), 'A') || setweight(to_tsvector('english', content), 'B')
  ) stored,
  -- Lets the upsert skip a paid re-embed when the text has not changed.
  content_hash text generated always as (md5(title || E'\n' || content)) stored,
  embedding extensions.vector(768),
  -- Which model produced `embedding`, so a model switch can find and redo every vector.
  embedding_model text,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, source, external_id),
  constraint brain_documents_doc_type_check check (
    (source = 'product' and doc_type in ('feature_brief', 'roadmap', 'gtm_playbook', 'catalog_summary'))
    or (source = 'marketing' and doc_type in ('campaign', 'pillar_icp', 'hook', 'idea', 'experiment', 'research', 'case_study'))
  ),
  constraint brain_documents_embedding_model_check check ((embedding is null) = (embedding_model is null))
);

create index brain_documents_project_source_idx on public.brain_documents (project_id, source, doc_type);
create index brain_documents_fts_idx on public.brain_documents using gin (fts);
create index brain_documents_embedding_idx on public.brain_documents using hnsw (embedding extensions.vector_cosine_ops);

create trigger brain_documents_set_updated_at before update on public.brain_documents
  for each row execute function public.set_updated_at();

-- Text edited without a fresh vector drops the old one, so search never ranks by a vector of different words.
create function public.brain_documents_clear_stale_embedding()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (new.title, new.content) is distinct from (old.title, old.content)
     and new.embedding::text is not distinct from old.embedding::text then
    new.embedding := null;
    new.embedding_model := null;
  end if;
  return new;
end;
$$;
revoke execute on function public.brain_documents_clear_stale_embedding() from public, anon, authenticated;

create trigger brain_documents_clear_stale_embedding before update on public.brain_documents
  for each row execute function public.brain_documents_clear_stale_embedding();

alter table public.brain_documents enable row level security;
revoke all on public.brain_documents from anon;
grant select, insert, update, delete on public.brain_documents to authenticated;
create policy "project members manage brain_documents" on public.brain_documents
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));

-- Scores each hit by weight / (rrf_k + rank) summed over the legs that found it; a null query_embedding means keyword-only, and RLS limits it to the caller's projects.
create function public.hybrid_search_brain(
  project uuid,
  query_text text,
  query_embedding extensions.vector(768) default null,
  match_count integer default 10,
  filter_source text default null,
  filter_doc_types text[] default null,
  full_text_weight double precision default 1,
  semantic_weight double precision default 1,
  rrf_k integer default 50
)
returns table (
  id uuid,
  source text,
  doc_type text,
  external_id text,
  title text,
  content text,
  metadata jsonb,
  updated_at timestamptz,
  score double precision,
  full_text_rank bigint,
  semantic_rank bigint
)
language sql
stable
security invoker
set search_path = ''
-- Keep scanning the HNSW index until enough rows pass the project filter (pgvector 0.8+).
set hnsw.iterative_scan = strict_order
as $$
  -- Any stemmed, non-stop word may match (OR), so a long question still finds documents; ranking rewards matching more of them.
  with keywords as (
    select (
      select string_agg('''' || replace(replace(lexeme, '\', '\\'), '''', '''''') || '''', ' | ')
      from unnest(tsvector_to_array(to_tsvector('english', coalesce(query_text, '')))) as lexeme
    )::tsquery as tsq
  ),
  full_text as (
    select d.id,
           row_number() over (order by ts_rank_cd(d.fts, k.tsq) desc, d.updated_at desc) as rank_ix
    from public.brain_documents d, keywords k
    where d.project_id = project
      and (filter_source is null or d.source = filter_source)
      and (filter_doc_types is null or d.doc_type = any (filter_doc_types))
      and d.fts @@ k.tsq
    order by rank_ix
    limit least(greatest(coalesce(match_count, 10), 1), 50) * 2
  ),
  semantic as (
    select d.id,
           row_number() over (order by d.embedding operator(extensions.<=>) query_embedding) as rank_ix
    from public.brain_documents d
    where query_embedding is not null
      and d.embedding is not null
      and d.project_id = project
      and (filter_source is null or d.source = filter_source)
      and (filter_doc_types is null or d.doc_type = any (filter_doc_types))
    order by rank_ix
    limit least(greatest(coalesce(match_count, 10), 1), 50) * 2
  )
  select d.id, d.source, d.doc_type, d.external_id, d.title, d.content, d.metadata, d.updated_at,
         coalesce(full_text_weight / (coalesce(rrf_k, 50) + ft.rank_ix), 0)
           + coalesce(semantic_weight / (coalesce(rrf_k, 50) + s.rank_ix), 0) as score,
         ft.rank_ix as full_text_rank,
         s.rank_ix as semantic_rank
  from full_text ft
  full outer join semantic s on s.id = ft.id
  join public.brain_documents d on d.id = coalesce(ft.id, s.id)
  order by score desc, d.updated_at desc
  limit least(greatest(coalesce(match_count, 10), 1), 50)
$$;

revoke execute on function public.hybrid_search_brain(uuid, text, extensions.vector, integer, text, text[], double precision, double precision, integer) from public, anon;
grant execute on function public.hybrid_search_brain(uuid, text, extensions.vector, integer, text, text[], double precision, double precision, integer) to authenticated;
