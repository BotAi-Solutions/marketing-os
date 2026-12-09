-- India B2C (KareerNXT): shared channel options, EdTech, a language field, and the short_videos section; generated from src/lib/schema/sections.ts.

-- Option lists that grew: each check constraint is replaced with the registry's current options.
alter table public.campaigns drop constraint campaigns_primary_channels_check,
  add constraint campaigns_primary_channels_check check (primary_channels <@ array['LinkedIn', 'Website', 'Landing page', 'LinkedIn Ads', 'Google Ads', 'Email', 'Instagram Reels', 'YouTube Shorts', 'WhatsApp', 'Reddit']::text[]);
alter table public.pillars_icps drop constraint pillars_icps_industry_check,
  add constraint pillars_icps_industry_check check (industry <@ array['Logistics', 'Healthcare', 'Fintech', 'SaaS', 'Retail', 'Manufacturing', 'EdTech', 'Other']::text[]);
alter table public.hooks drop constraint hooks_channel_fit_check,
  add constraint hooks_channel_fit_check check (channel_fit <@ array['LinkedIn', 'Website', 'Landing page', 'Ads', 'Email', 'Instagram Reels', 'YouTube Shorts', 'WhatsApp', 'Reddit']::text[]);
alter table public.case_studies drop constraint case_studies_industry_check,
  add constraint case_studies_industry_check check (industry in ('Logistics', 'Healthcare', 'Fintech', 'SaaS', 'Retail', 'Manufacturing', 'EdTech', 'Developer tools', 'Other'));
alter table public.website_content drop constraint website_content_content_type_check,
  add constraint website_content_content_type_check check (content_type in ('Service page', 'Industry page', 'Blog post', 'About / Company', 'Case study page', 'FAQ', 'Resource / Guide', 'Programmatic SEO page'));
alter table public.landing_pages drop constraint landing_pages_traffic_sources_check,
  add constraint landing_pages_traffic_sources_check check (traffic_sources <@ array['LinkedIn Ads', 'Google Ads', 'LinkedIn organic', 'Email', 'Direct', 'Instagram Reels', 'YouTube Shorts', 'WhatsApp', 'Reddit']::text[]);
alter table public.experiments drop constraint experiments_channel_check,
  add constraint experiments_channel_check check (channel in ('LinkedIn', 'Landing page', 'Website', 'LinkedIn Ads', 'Google Ads', 'Email', 'Instagram Reels', 'YouTube Shorts', 'WhatsApp', 'Reddit'));
alter table public.metrics_log drop constraint metrics_log_channel_check,
  add constraint metrics_log_channel_check check (channel in ('LinkedIn organic', 'LinkedIn Ads', 'Google Ads', 'Website / SEO', 'Landing page', 'Email', 'Instagram Reels', 'YouTube Shorts', 'WhatsApp', 'Reddit'));
alter table public.metrics_log drop constraint metrics_log_source_check,
  add constraint metrics_log_source_check check (source in ('Manual', 'LinkedIn Analytics', 'LinkedIn Campaign Manager', 'Google Ads', 'GA4', 'CRM', 'Instagram Insights', 'YouTube Studio', 'WhatsApp Business'));
alter table public.research_items drop constraint research_items_industries_check,
  add constraint research_items_industries_check check (industries <@ array['Logistics', 'Healthcare', 'Fintech', 'SaaS', 'AI / LLM', 'Software services', 'EdTech']::text[]);

-- Language (English / Hindi / Hinglish) on hooks and content.
alter table public.hooks add column language text check (language in ('English', 'Hindi', 'Hinglish'));
alter table public.linkedin_posts add column language text check (language in ('English', 'Hindi', 'Hinglish'));
alter table public.blogs add column language text check (language in ('English', 'Hindi', 'Hinglish'));
alter table public.landing_pages add column language text check (language in ('English', 'Hindi', 'Hinglish'));

-- Short Videos (/short-videos)
create table public.short_videos (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id),
  title text not null default 'Untitled',
  status text default 'Idea' check (status in ('Idea', 'Brief', 'Drafting', 'AI Review', 'Approved', 'Scheduled', 'Published', 'Measuring', 'Done')),
  platforms text[] not null default '{}' check (platforms <@ array['Instagram Reels', 'YouTube Shorts']::text[]),
  format text check (format in ('Talking head', 'Voiceover + B-roll', 'Text on screen', 'Skit', 'Screen recording')),
  language text check (language in ('English', 'Hindi', 'Hinglish')),
  variant text check (variant in ('A', 'B', 'C', 'D', 'Control')),
  duration_seconds numeric,
  publish_date date,
  creator text,
  video_url text,
  ai_assisted boolean not null default false,
  hook_first_seconds text,
  script text,
  caption text,
  cta text,
  views numeric,
  likes numeric,
  comments numeric,
  shares numeric,
  saves numeric,
  follows numeric,
  sign_ups numeric,
  engagement_rate numeric generated always as (round((coalesce(likes, 0) + coalesce(comments, 0) + coalesce(shares, 0) + coalesce(saves, 0)) / nullif(views, 0), 4)) stored,
  campaign_id uuid,
  experiment_id uuid,
  hook_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint short_videos_project_id_id_key unique (project_id, id),
  constraint short_videos_campaign_id_fkey foreign key (project_id, campaign_id) references public.campaigns (project_id, id) on delete set null (campaign_id),
  constraint short_videos_experiment_id_fkey foreign key (project_id, experiment_id) references public.experiments (project_id, id) on delete set null (experiment_id),
  constraint short_videos_hook_id_fkey foreign key (project_id, hook_id) references public.hooks (project_id, id) on delete set null (hook_id)
);
create index short_videos_campaign_id_idx on public.short_videos (campaign_id);
create index short_videos_experiment_id_idx on public.short_videos (experiment_id);
create index short_videos_hook_id_idx on public.short_videos (hook_id);
create trigger short_videos_set_updated_at before update on public.short_videos
  for each row execute function public.set_updated_at();
alter table public.short_videos enable row level security;
revoke all on public.short_videos from anon;
grant select, insert, update, delete on public.short_videos to authenticated;
create policy "project members manage short_videos" on public.short_videos
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));

create table public.short_videos_pillars (
  project_id uuid not null,
  short_videos_id uuid not null,
  pillars_icps_id uuid not null,
  primary key (short_videos_id, pillars_icps_id),
  constraint short_videos_pillars_short_videos_id_fkey foreign key (project_id, short_videos_id) references public.short_videos (project_id, id) on delete cascade,
  constraint short_videos_pillars_pillars_icps_id_fkey foreign key (project_id, pillars_icps_id) references public.pillars_icps (project_id, id) on delete cascade
);
create index short_videos_pillars_pillars_icps_id_idx on public.short_videos_pillars (pillars_icps_id);
alter table public.short_videos_pillars enable row level security;
revoke all on public.short_videos_pillars from anon;
grant select, insert, update, delete on public.short_videos_pillars to authenticated;
create policy "project members manage short_videos_pillars" on public.short_videos_pillars
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));

create table public.short_videos_assets (
  project_id uuid not null,
  short_videos_id uuid not null,
  assets_id uuid not null,
  primary key (short_videos_id, assets_id),
  constraint short_videos_assets_short_videos_id_fkey foreign key (project_id, short_videos_id) references public.short_videos (project_id, id) on delete cascade,
  constraint short_videos_assets_assets_id_fkey foreign key (project_id, assets_id) references public.assets (project_id, id) on delete cascade
);
create index short_videos_assets_assets_id_idx on public.short_videos_assets (assets_id);
alter table public.short_videos_assets enable row level security;
revoke all on public.short_videos_assets from anon;
grant select, insert, update, delete on public.short_videos_assets to authenticated;
create policy "project members manage short_videos_assets" on public.short_videos_assets
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));

-- The metrics log can point at a video (per-platform numbers for cross-posted videos).
alter table public.metrics_log add column short_video_id uuid,
  add constraint metrics_log_short_video_id_fkey foreign key (project_id, short_video_id) references public.short_videos (project_id, id) on delete set null (short_video_id);
create index metrics_log_short_video_id_idx on public.metrics_log (short_video_id);
