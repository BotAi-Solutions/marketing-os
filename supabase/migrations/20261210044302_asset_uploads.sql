-- Asset uploads: a private `assets` Storage bucket split into one folder per project, a `file` column on assets, and no more video options.

-- The uploaded file as the app stores it: {path, name, type, size, width?, height?}; the path must sit in the row's own project folder.
alter table public.assets add column file jsonb;
alter table public.assets add constraint assets_file_check check (
  file is null
  or (
    jsonb_typeof(file) = 'object'
    and jsonb_typeof(file -> 'path') = 'string'
    and jsonb_typeof(file -> 'name') = 'string'
    and jsonb_typeof(file -> 'type') = 'string'
    and jsonb_typeof(file -> 'size') = 'number'
    and starts_with(file ->> 'path', project_id::text || '/')
  )
);

-- Videos are tracked in Short Videos, so video asset types and video-only AI tools go; existing rows fall back to 'Other'.
update public.assets set asset_type = 'Other' where asset_type = 'Video';
update public.assets set ai_tool = 'Other' where ai_tool in ('Runway', 'Veo', 'HeyGen');

alter table public.assets
  drop constraint assets_asset_type_check,
  add constraint assets_asset_type_check check (
    asset_type in ('Image', 'Logo/Brand', 'Deck/PDF', 'Screenshot', 'Template', 'Testimonial', 'Other')
  ),
  drop constraint assets_ai_tool_check,
  add constraint assets_ai_tool_check check (ai_tool in ('Midjourney', 'DALL-E / GPT Image', 'Flux', 'Other'));

-- Private bucket: no public URLs, 20 MB per file, images and PDFs only (enforced by Storage itself, not just the browser).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'assets',
  'assets',
  false,
  20971520,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/svg+xml', 'application/pdf']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Object paths are `<project id>/<random>/<file name>`: members of that project may read, add and delete; nobody may overwrite.
create policy "project members read asset files"
on storage.objects for select to authenticated
using (
  bucket_id = 'assets'
  and (storage.foldername(name))[1] in (
    select pm.project_id::text from public.project_members pm where pm.user_id = (select auth.uid())
  )
);

create policy "project members upload asset files"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'assets'
  and (storage.foldername(name))[1] in (
    select pm.project_id::text from public.project_members pm where pm.user_id = (select auth.uid())
  )
);

create policy "project members delete asset files"
on storage.objects for delete to authenticated
using (
  bucket_id = 'assets'
  and (storage.foldername(name))[1] in (
    select pm.project_id::text from public.project_members pm where pm.user_id = (select auth.uid())
  )
);
