-- Initial schema generated from src/lib/schema/sections.ts: one table per section, junction tables for many-relations, team-only RLS.

-- Access model: a signed-in user may read and write everything only when an admin has set
-- app_metadata.team_member = true on their account (users cannot edit app_metadata themselves).

-- Keeps updated_at current on every write.
create function public.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke execute on function public.set_updated_at() from public, anon, authenticated;

-- Campaigns (/campaigns)
create table public.campaigns (
  id uuid primary key default gen_random_uuid(),
  title text not null default 'Untitled',
  status text default 'Planning' check (status in ('Planning', 'Active', 'Paused', 'Completed', 'Archived')),
  goal text check (goal in ('Brand awareness', 'Lead generation', 'Demand capture', 'Event/webinar', 'Nurture')),
  primary_channels text[] not null default '{}' check (primary_channels <@ array['LinkedIn', 'Website', 'Landing page', 'LinkedIn Ads', 'Google Ads', 'Email']::text[]),
  start_date date,
  end_date date,
  owner text,
  target_audience text,
  offer_cta text,
  budget numeric,
  target_leads numeric,
  brief text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger campaigns_set_updated_at before update on public.campaigns
  for each row execute function public.set_updated_at();
alter table public.campaigns enable row level security;
revoke all on public.campaigns from anon;
grant select, insert, update, delete on public.campaigns to authenticated;
create policy "team members manage campaigns" on public.campaigns
  for all to authenticated
  using ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)))
  with check ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)));

-- Pillars & ICPs (/pillars)
create table public.pillars_icps (
  id uuid primary key default gen_random_uuid(),
  title text not null default 'Untitled',
  status text default 'Draft' check (status in ('Draft', 'Active', 'Retired')),
  type text check (type in ('Content pillar', 'ICP', 'Persona', 'Messaging angle')),
  industry text[] not null default '{}' check (industry <@ array['Logistics', 'Healthcare', 'Fintech', 'SaaS', 'Retail', 'Manufacturing', 'Other']::text[]),
  description text,
  pain_points text,
  key_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger pillars_icps_set_updated_at before update on public.pillars_icps
  for each row execute function public.set_updated_at();
alter table public.pillars_icps enable row level security;
revoke all on public.pillars_icps from anon;
grant select, insert, update, delete on public.pillars_icps to authenticated;
create policy "team members manage pillars_icps" on public.pillars_icps
  for all to authenticated
  using ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)))
  with check ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)));

-- Hooks (/hooks)
create table public.hooks (
  id uuid primary key default gen_random_uuid(),
  title text not null default 'Untitled',
  status text default 'Idea' check (status in ('Idea', 'Testing', 'Proven', 'Retired')),
  hook_type text check (hook_type in ('Contrarian', 'Story', 'Stat/Proof', 'Question', 'How-to', 'Mistake/Lesson', 'Behind the scenes')),
  funnel_stage text check (funnel_stage in ('Awareness', 'Consideration', 'Decision')),
  channel_fit text[] not null default '{}' check (channel_fit <@ array['LinkedIn', 'Website', 'Landing page', 'Ads', 'Email']::text[]),
  times_used numeric default 0,
  times_won numeric default 0,
  example_post text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger hooks_set_updated_at before update on public.hooks
  for each row execute function public.set_updated_at();
alter table public.hooks enable row level security;
revoke all on public.hooks from anon;
grant select, insert, update, delete on public.hooks to authenticated;
create policy "team members manage hooks" on public.hooks
  for all to authenticated
  using ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)))
  with check ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)));

-- Ideas (/ideas)
create table public.ideas (
  id uuid primary key default gen_random_uuid(),
  title text not null default 'Untitled',
  status text default 'Inbox' check (status in ('Inbox', 'Exploring', 'Validating', 'Approved', 'Shipped', 'Parked')),
  idea_type text check (idea_type in ('Service idea', 'Offer / package', 'Hook', 'Positioning angle', 'Campaign concept', 'Content series', 'Other')),
  priority text check (priority in ('High', 'Medium', 'Low')),
  impact text check (impact in ('High', 'Medium', 'Low')),
  effort text check (effort in ('S', 'M', 'L')),
  source text check (source in ('Team brainstorm', 'Client call', 'Competitor watch', 'AI brainstorm', 'Research', 'Event / conversation')),
  owner text,
  related_service text,
  one_line text,
  why_it_could_work text,
  draft_hook text,
  campaign_id uuid references public.campaigns (id) on delete set null,
  hook_id uuid references public.hooks (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index ideas_campaign_id_idx on public.ideas (campaign_id);
create index ideas_hook_id_idx on public.ideas (hook_id);
create trigger ideas_set_updated_at before update on public.ideas
  for each row execute function public.set_updated_at();
alter table public.ideas enable row level security;
revoke all on public.ideas from anon;
grant select, insert, update, delete on public.ideas to authenticated;
create policy "team members manage ideas" on public.ideas
  for all to authenticated
  using ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)))
  with check ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)));

-- Experiments (/experiments)
create table public.experiments (
  id uuid primary key default gen_random_uuid(),
  title text not null default 'Untitled',
  status text default 'Planned' check (status in ('Planned', 'Running', 'Analyzing', 'Concluded', 'Abandoned')),
  channel text check (channel in ('LinkedIn', 'Landing page', 'Website', 'LinkedIn Ads', 'Google Ads', 'Email')),
  variable_tested text check (variable_tested in ('Hook', 'CTA', 'Format', 'Visual', 'Headline', 'Offer', 'Audience', 'Posting time')),
  primary_metric text check (primary_metric in ('Impressions', 'Engagement rate', 'CTR', 'Conversion rate', 'Leads', 'Cost per lead')),
  start_date date,
  end_date date,
  hypothesis text,
  learning text,
  winner text,
  lift_pct numeric,
  campaign_id uuid references public.campaigns (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index experiments_campaign_id_idx on public.experiments (campaign_id);
create trigger experiments_set_updated_at before update on public.experiments
  for each row execute function public.set_updated_at();
alter table public.experiments enable row level security;
revoke all on public.experiments from anon;
grant select, insert, update, delete on public.experiments to authenticated;
create policy "team members manage experiments" on public.experiments
  for all to authenticated
  using ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)))
  with check ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)));

-- Case Studies (/case-studies)
create table public.case_studies (
  id uuid primary key default gen_random_uuid(),
  title text not null default 'Untitled',
  status text default 'Draft' check (status in ('Draft', 'In review', 'Published', 'Archived')),
  client text,
  industry text check (industry in ('Logistics', 'Healthcare', 'Fintech', 'SaaS', 'Retail', 'Manufacturing', 'Developer tools', 'Other')),
  service_types text[] not null default '{}' check (service_types <@ array['Custom software', 'Legacy modernization', 'AI / LLM solutions', 'Web / 3D', 'Developer tooling', 'Thought leadership']::text[]),
  key_stat text,
  duration text,
  tech_stack text,
  original_page text,
  testimonial_status text check (testimonial_status in ('Missing', 'Requested', 'Received', 'Not applicable')),
  client_approval text check (client_approval in ('Not requested', 'Pending', 'Approved to publish', 'Anonymize')),
  one_line_summary text,
  linkedin_angle text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger case_studies_set_updated_at before update on public.case_studies
  for each row execute function public.set_updated_at();
alter table public.case_studies enable row level security;
revoke all on public.case_studies from anon;
grant select, insert, update, delete on public.case_studies to authenticated;
create policy "team members manage case_studies" on public.case_studies
  for all to authenticated
  using ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)))
  with check ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)));

-- LinkedIn Posts (/linkedin-posts)
create table public.linkedin_posts (
  id uuid primary key default gen_random_uuid(),
  title text not null default 'Untitled',
  status text default 'Idea' check (status in ('Idea', 'Brief', 'Drafting', 'AI Review', 'Approved', 'Scheduled', 'Published', 'Measuring', 'Done')),
  variant text check (variant in ('A', 'B', 'C', 'D', 'Control')),
  post_type text check (post_type in ('Case study', 'Thought leadership', 'Behind the scenes', 'Product/service', 'News commentary', 'Hiring/culture')),
  format text check (format in ('Text', 'Image', 'Carousel', 'Video', 'Poll', 'Document')),
  publish_date date,
  author text,
  post_url text,
  ai_assisted boolean not null default false,
  hook_first_lines text,
  body text,
  cta text,
  impressions numeric,
  reactions numeric,
  comments numeric,
  reposts numeric,
  link_clicks numeric,
  leads numeric,
  engagement_rate numeric generated always as (round((coalesce(reactions, 0) + coalesce(comments, 0) + coalesce(reposts, 0)) / nullif(impressions, 0), 4)) stored,
  campaign_id uuid references public.campaigns (id) on delete set null,
  experiment_id uuid references public.experiments (id) on delete set null,
  hook_id uuid references public.hooks (id) on delete set null,
  case_study_id uuid references public.case_studies (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index linkedin_posts_campaign_id_idx on public.linkedin_posts (campaign_id);
create index linkedin_posts_experiment_id_idx on public.linkedin_posts (experiment_id);
create index linkedin_posts_hook_id_idx on public.linkedin_posts (hook_id);
create index linkedin_posts_case_study_id_idx on public.linkedin_posts (case_study_id);
create trigger linkedin_posts_set_updated_at before update on public.linkedin_posts
  for each row execute function public.set_updated_at();
alter table public.linkedin_posts enable row level security;
revoke all on public.linkedin_posts from anon;
grant select, insert, update, delete on public.linkedin_posts to authenticated;
create policy "team members manage linkedin_posts" on public.linkedin_posts
  for all to authenticated
  using ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)))
  with check ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)));

-- Blogs (/blogs)
create table public.blogs (
  id uuid primary key default gen_random_uuid(),
  title text not null default 'Untitled',
  status text default 'Idea' check (status in ('Idea', 'Brief', 'Drafting', 'AI Review', 'Approved', 'Scheduled', 'Published', 'Measuring', 'Done')),
  blog_type text check (blog_type in ('Thought leadership', 'How-to / Tutorial', 'Case study deep-dive', 'Industry trend', 'Technical deep-dive', 'Comparison / Guide')),
  funnel_stage text check (funnel_stage in ('Awareness', 'Consideration', 'Decision')),
  search_intent text check (search_intent in ('Informational', 'Commercial', 'Transactional')),
  target_keyword text,
  publish_date date,
  author text,
  blog_url text,
  ai_assisted boolean not null default false,
  meta_description text,
  body text,
  word_count numeric,
  page_views numeric,
  leads numeric,
  campaign_id uuid references public.campaigns (id) on delete set null,
  experiment_id uuid references public.experiments (id) on delete set null,
  hook_id uuid references public.hooks (id) on delete set null,
  case_study_id uuid references public.case_studies (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index blogs_campaign_id_idx on public.blogs (campaign_id);
create index blogs_experiment_id_idx on public.blogs (experiment_id);
create index blogs_hook_id_idx on public.blogs (hook_id);
create index blogs_case_study_id_idx on public.blogs (case_study_id);
create trigger blogs_set_updated_at before update on public.blogs
  for each row execute function public.set_updated_at();
alter table public.blogs enable row level security;
revoke all on public.blogs from anon;
grant select, insert, update, delete on public.blogs to authenticated;
create policy "team members manage blogs" on public.blogs
  for all to authenticated
  using ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)))
  with check ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)));

-- Website Content (/website-content)
create table public.website_content (
  id uuid primary key default gen_random_uuid(),
  title text not null default 'Untitled',
  status text default 'Idea' check (status in ('Idea', 'Brief', 'Drafting', 'AI Review', 'Approved', 'Scheduled', 'Published', 'Measuring', 'Needs refresh', 'Done')),
  content_type text check (content_type in ('Service page', 'Industry page', 'Blog post', 'About / Company', 'Case study page', 'FAQ', 'Resource / Guide')),
  variant text check (variant in ('A', 'B', 'C', 'Control')),
  search_intent text check (search_intent in ('Informational', 'Commercial', 'Transactional', 'Navigational')),
  target_keyword text,
  url_slug text,
  live_url text,
  owner text,
  ai_assisted boolean not null default false,
  publish_date date,
  last_refreshed date,
  next_review date,
  meta_title text,
  meta_description text,
  body text,
  monthly_visits numeric,
  conversions numeric,
  avg_search_position numeric,
  campaign_id uuid references public.campaigns (id) on delete set null,
  experiment_id uuid references public.experiments (id) on delete set null,
  case_study_id uuid references public.case_studies (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index website_content_campaign_id_idx on public.website_content (campaign_id);
create index website_content_experiment_id_idx on public.website_content (experiment_id);
create index website_content_case_study_id_idx on public.website_content (case_study_id);
create trigger website_content_set_updated_at before update on public.website_content
  for each row execute function public.set_updated_at();
alter table public.website_content enable row level security;
revoke all on public.website_content from anon;
grant select, insert, update, delete on public.website_content to authenticated;
create policy "team members manage website_content" on public.website_content
  for all to authenticated
  using ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)))
  with check ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)));

-- Landing Pages (/landing-pages)
create table public.landing_pages (
  id uuid primary key default gen_random_uuid(),
  title text not null default 'Untitled',
  status text default 'Idea' check (status in ('Idea', 'Brief', 'Drafting', 'AI Review', 'Approved', 'Scheduled', 'Published', 'Measuring', 'Done')),
  variant text check (variant in ('A', 'B', 'C', 'D', 'Control')),
  platform text check (platform in ('Webflow', 'Framer', 'WordPress', 'Custom code', 'Other')),
  traffic_sources text[] not null default '{}' check (traffic_sources <@ array['LinkedIn Ads', 'Google Ads', 'LinkedIn organic', 'Email', 'Direct']::text[]),
  live_url text,
  owner text,
  publish_date date,
  ai_assisted boolean not null default false,
  headline text,
  subheadline text,
  offer text,
  cta_text text,
  visits numeric,
  conversions numeric,
  spend numeric,
  conversion_rate numeric generated always as (round(coalesce(conversions, 0) / nullif(visits, 0), 4)) stored,
  cost_per_lead numeric generated always as (round(coalesce(spend, 0) / nullif(conversions, 0), 2)) stored,
  campaign_id uuid references public.campaigns (id) on delete set null,
  experiment_id uuid references public.experiments (id) on delete set null,
  hook_id uuid references public.hooks (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index landing_pages_campaign_id_idx on public.landing_pages (campaign_id);
create index landing_pages_experiment_id_idx on public.landing_pages (experiment_id);
create index landing_pages_hook_id_idx on public.landing_pages (hook_id);
create trigger landing_pages_set_updated_at before update on public.landing_pages
  for each row execute function public.set_updated_at();
alter table public.landing_pages enable row level security;
revoke all on public.landing_pages from anon;
grant select, insert, update, delete on public.landing_pages to authenticated;
create policy "team members manage landing_pages" on public.landing_pages
  for all to authenticated
  using ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)))
  with check ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)));

-- Assets (/assets)
create table public.assets (
  id uuid primary key default gen_random_uuid(),
  title text not null default 'Untitled',
  status text default 'Draft' check (status in ('Draft', 'Approved', 'Archived')),
  asset_type text check (asset_type in ('Image', 'Video', 'Logo/Brand', 'Deck/PDF', 'Screenshot', 'Template', 'Testimonial', 'Other')),
  source text check (source in ('Original', 'AI-generated', 'Stock', 'Client-provided')),
  ai_tool text check (ai_tool in ('Midjourney', 'DALL-E / GPT Image', 'Flux', 'Runway', 'Veo', 'HeyGen', 'Other')),
  tags text[] not null default '{}' check (tags <@ array['Case study', 'LinkedIn', 'Landing page', 'Ad creative', 'Brand']::text[]),
  usage_rights text check (usage_rights in ('Internal only', 'Public OK', 'Needs client approval')),
  link text,
  ai_prompt text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger assets_set_updated_at before update on public.assets
  for each row execute function public.set_updated_at();
alter table public.assets enable row level security;
revoke all on public.assets from anon;
grant select, insert, update, delete on public.assets to authenticated;
create policy "team members manage assets" on public.assets
  for all to authenticated
  using ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)))
  with check ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)));

-- Prompts (/prompts)
create table public.prompts (
  id uuid primary key default gen_random_uuid(),
  title text not null default 'Untitled',
  status text default 'Draft' check (status in ('Draft', 'Testing', 'Approved', 'Retired')),
  use_case text check (use_case in ('LinkedIn post', 'Hook variants', 'Case study rewrite', 'Landing page copy', 'SEO / blog', 'Image generation', 'Video generation', 'Research summary', 'Brand voice / system')),
  tool_model text check (tool_model in ('Claude', 'Notion AI', 'ChatGPT', 'Midjourney', 'Runway', 'Other')),
  version numeric default 1,
  quality_rating smallint check (quality_rating between 1 and 5),
  owner text,
  prompt text,
  inputs_needed text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger prompts_set_updated_at before update on public.prompts
  for each row execute function public.set_updated_at();
alter table public.prompts enable row level security;
revoke all on public.prompts from anon;
grant select, insert, update, delete on public.prompts to authenticated;
create policy "team members manage prompts" on public.prompts
  for all to authenticated
  using ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)))
  with check ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)));

-- Metrics (/metrics)
create table public.metrics_log (
  id uuid primary key default gen_random_uuid(),
  title text not null default 'Untitled',
  channel text check (channel in ('LinkedIn organic', 'LinkedIn Ads', 'Google Ads', 'Website / SEO', 'Landing page', 'Email')),
  source text check (source in ('Manual', 'LinkedIn Analytics', 'LinkedIn Campaign Manager', 'Google Ads', 'GA4', 'CRM')),
  period_start date,
  period_end date,
  impressions numeric,
  clicks numeric,
  leads numeric,
  mqls numeric,
  spend numeric,
  ctr numeric generated always as (round(coalesce(clicks, 0) / nullif(impressions, 0), 4)) stored,
  cost_per_lead numeric generated always as (round(coalesce(spend, 0) / nullif(leads, 0), 2)) stored,
  click_to_lead_rate numeric generated always as (round(coalesce(leads, 0) / nullif(clicks, 0), 4)) stored,
  notes text,
  campaign_id uuid references public.campaigns (id) on delete set null,
  experiment_id uuid references public.experiments (id) on delete set null,
  landing_page_id uuid references public.landing_pages (id) on delete set null,
  linkedin_post_id uuid references public.linkedin_posts (id) on delete set null,
  website_page_id uuid references public.website_content (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index metrics_log_campaign_id_idx on public.metrics_log (campaign_id);
create index metrics_log_experiment_id_idx on public.metrics_log (experiment_id);
create index metrics_log_landing_page_id_idx on public.metrics_log (landing_page_id);
create index metrics_log_linkedin_post_id_idx on public.metrics_log (linkedin_post_id);
create index metrics_log_website_page_id_idx on public.metrics_log (website_page_id);
create trigger metrics_log_set_updated_at before update on public.metrics_log
  for each row execute function public.set_updated_at();
alter table public.metrics_log enable row level security;
revoke all on public.metrics_log from anon;
grant select, insert, update, delete on public.metrics_log to authenticated;
create policy "team members manage metrics_log" on public.metrics_log
  for all to authenticated
  using ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)))
  with check ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)));

-- Research (/research)
create table public.research_items (
  id uuid primary key default gen_random_uuid(),
  title text not null default 'Untitled',
  status text default 'New' check (status in ('New', 'Reviewed', 'Used in content', 'Ignored')),
  category text check (category in ('Industry news', 'Company news', 'Competitor', 'Trend / report', 'Keyword / topic idea', 'Customer insight')),
  relevance text check (relevance in ('High', 'Medium', 'Low')),
  industries text[] not null default '{}' check (industries <@ array['Logistics', 'Healthcare', 'Fintech', 'SaaS', 'AI / LLM', 'Software services']::text[]),
  source_name text,
  source_url text,
  date_found date,
  competitor text,
  summary text,
  content_angle text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger research_items_set_updated_at before update on public.research_items
  for each row execute function public.set_updated_at();
alter table public.research_items enable row level security;
revoke all on public.research_items from anon;
grant select, insert, update, delete on public.research_items to authenticated;
create policy "team members manage research_items" on public.research_items
  for all to authenticated
  using ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)))
  with check ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)));

-- Prospects (/prospects)
create table public.prospects (
  id uuid primary key default gen_random_uuid(),
  title text not null default 'Untitled',
  pipeline_stage text default '1 Discovered' check (pipeline_stage in ('1 Discovered', '2 Company enriched', '3 Contact matched', '4 Email found', '5 Email verified', '6 Researched', '7 Ready for outreach', 'Excluded')),
  industry text,
  company_size text,
  website text,
  location text,
  contact_name text,
  job_title text,
  contact_linkedin text,
  email text,
  email_status text check (email_status in ('Not checked', 'Verified', 'Risky', 'Invalid')),
  source_tools text[] not null default '{}' check (source_tools <@ array['Apollo', 'LinkedIn Sales Navigator', 'Anymailfinder', 'Tavily', 'Manual', 'Other']::text[]),
  owner text,
  last_enriched date,
  research_notes text,
  campaign_id uuid references public.campaigns (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index prospects_campaign_id_idx on public.prospects (campaign_id);
create trigger prospects_set_updated_at before update on public.prospects
  for each row execute function public.set_updated_at();
alter table public.prospects enable row level security;
revoke all on public.prospects from anon;
grant select, insert, update, delete on public.prospects to authenticated;
create policy "team members manage prospects" on public.prospects
  for all to authenticated
  using ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)))
  with check ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)));

-- Many-relations: <table>_<field>(<table>_id, <target>_id); deleting either side removes the link.
create table public.hooks_pillars (
  hooks_id uuid not null references public.hooks (id) on delete cascade,
  pillars_icps_id uuid not null references public.pillars_icps (id) on delete cascade,
  primary key (hooks_id, pillars_icps_id)
);
create index hooks_pillars_pillars_icps_id_idx on public.hooks_pillars (pillars_icps_id);
alter table public.hooks_pillars enable row level security;
revoke all on public.hooks_pillars from anon;
grant select, insert, update, delete on public.hooks_pillars to authenticated;
create policy "team members manage hooks_pillars" on public.hooks_pillars
  for all to authenticated
  using ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)))
  with check ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)));

create table public.ideas_icps (
  ideas_id uuid not null references public.ideas (id) on delete cascade,
  pillars_icps_id uuid not null references public.pillars_icps (id) on delete cascade,
  primary key (ideas_id, pillars_icps_id)
);
create index ideas_icps_pillars_icps_id_idx on public.ideas_icps (pillars_icps_id);
alter table public.ideas_icps enable row level security;
revoke all on public.ideas_icps from anon;
grant select, insert, update, delete on public.ideas_icps to authenticated;
create policy "team members manage ideas_icps" on public.ideas_icps
  for all to authenticated
  using ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)))
  with check ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)));

create table public.linkedin_posts_pillars (
  linkedin_posts_id uuid not null references public.linkedin_posts (id) on delete cascade,
  pillars_icps_id uuid not null references public.pillars_icps (id) on delete cascade,
  primary key (linkedin_posts_id, pillars_icps_id)
);
create index linkedin_posts_pillars_pillars_icps_id_idx on public.linkedin_posts_pillars (pillars_icps_id);
alter table public.linkedin_posts_pillars enable row level security;
revoke all on public.linkedin_posts_pillars from anon;
grant select, insert, update, delete on public.linkedin_posts_pillars to authenticated;
create policy "team members manage linkedin_posts_pillars" on public.linkedin_posts_pillars
  for all to authenticated
  using ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)))
  with check ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)));

create table public.linkedin_posts_assets (
  linkedin_posts_id uuid not null references public.linkedin_posts (id) on delete cascade,
  assets_id uuid not null references public.assets (id) on delete cascade,
  primary key (linkedin_posts_id, assets_id)
);
create index linkedin_posts_assets_assets_id_idx on public.linkedin_posts_assets (assets_id);
alter table public.linkedin_posts_assets enable row level security;
revoke all on public.linkedin_posts_assets from anon;
grant select, insert, update, delete on public.linkedin_posts_assets to authenticated;
create policy "team members manage linkedin_posts_assets" on public.linkedin_posts_assets
  for all to authenticated
  using ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)))
  with check ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)));

create table public.blogs_pillars (
  blogs_id uuid not null references public.blogs (id) on delete cascade,
  pillars_icps_id uuid not null references public.pillars_icps (id) on delete cascade,
  primary key (blogs_id, pillars_icps_id)
);
create index blogs_pillars_pillars_icps_id_idx on public.blogs_pillars (pillars_icps_id);
alter table public.blogs_pillars enable row level security;
revoke all on public.blogs_pillars from anon;
grant select, insert, update, delete on public.blogs_pillars to authenticated;
create policy "team members manage blogs_pillars" on public.blogs_pillars
  for all to authenticated
  using ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)))
  with check ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)));

create table public.blogs_assets (
  blogs_id uuid not null references public.blogs (id) on delete cascade,
  assets_id uuid not null references public.assets (id) on delete cascade,
  primary key (blogs_id, assets_id)
);
create index blogs_assets_assets_id_idx on public.blogs_assets (assets_id);
alter table public.blogs_assets enable row level security;
revoke all on public.blogs_assets from anon;
grant select, insert, update, delete on public.blogs_assets to authenticated;
create policy "team members manage blogs_assets" on public.blogs_assets
  for all to authenticated
  using ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)))
  with check ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)));

create table public.website_content_pillars (
  website_content_id uuid not null references public.website_content (id) on delete cascade,
  pillars_icps_id uuid not null references public.pillars_icps (id) on delete cascade,
  primary key (website_content_id, pillars_icps_id)
);
create index website_content_pillars_pillars_icps_id_idx on public.website_content_pillars (pillars_icps_id);
alter table public.website_content_pillars enable row level security;
revoke all on public.website_content_pillars from anon;
grant select, insert, update, delete on public.website_content_pillars to authenticated;
create policy "team members manage website_content_pillars" on public.website_content_pillars
  for all to authenticated
  using ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)))
  with check ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)));

create table public.website_content_assets (
  website_content_id uuid not null references public.website_content (id) on delete cascade,
  assets_id uuid not null references public.assets (id) on delete cascade,
  primary key (website_content_id, assets_id)
);
create index website_content_assets_assets_id_idx on public.website_content_assets (assets_id);
alter table public.website_content_assets enable row level security;
revoke all on public.website_content_assets from anon;
grant select, insert, update, delete on public.website_content_assets to authenticated;
create policy "team members manage website_content_assets" on public.website_content_assets
  for all to authenticated
  using ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)))
  with check ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)));

create table public.landing_pages_case_studies (
  landing_pages_id uuid not null references public.landing_pages (id) on delete cascade,
  case_studies_id uuid not null references public.case_studies (id) on delete cascade,
  primary key (landing_pages_id, case_studies_id)
);
create index landing_pages_case_studies_case_studies_id_idx on public.landing_pages_case_studies (case_studies_id);
alter table public.landing_pages_case_studies enable row level security;
revoke all on public.landing_pages_case_studies from anon;
grant select, insert, update, delete on public.landing_pages_case_studies to authenticated;
create policy "team members manage landing_pages_case_studies" on public.landing_pages_case_studies
  for all to authenticated
  using ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)))
  with check ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)));

create table public.landing_pages_pillars (
  landing_pages_id uuid not null references public.landing_pages (id) on delete cascade,
  pillars_icps_id uuid not null references public.pillars_icps (id) on delete cascade,
  primary key (landing_pages_id, pillars_icps_id)
);
create index landing_pages_pillars_pillars_icps_id_idx on public.landing_pages_pillars (pillars_icps_id);
alter table public.landing_pages_pillars enable row level security;
revoke all on public.landing_pages_pillars from anon;
grant select, insert, update, delete on public.landing_pages_pillars to authenticated;
create policy "team members manage landing_pages_pillars" on public.landing_pages_pillars
  for all to authenticated
  using ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)))
  with check ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)));

create table public.landing_pages_assets (
  landing_pages_id uuid not null references public.landing_pages (id) on delete cascade,
  assets_id uuid not null references public.assets (id) on delete cascade,
  primary key (landing_pages_id, assets_id)
);
create index landing_pages_assets_assets_id_idx on public.landing_pages_assets (assets_id);
alter table public.landing_pages_assets enable row level security;
revoke all on public.landing_pages_assets from anon;
grant select, insert, update, delete on public.landing_pages_assets to authenticated;
create policy "team members manage landing_pages_assets" on public.landing_pages_assets
  for all to authenticated
  using ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)))
  with check ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)));

create table public.case_studies_campaigns (
  case_studies_id uuid not null references public.case_studies (id) on delete cascade,
  campaigns_id uuid not null references public.campaigns (id) on delete cascade,
  primary key (case_studies_id, campaigns_id)
);
create index case_studies_campaigns_campaigns_id_idx on public.case_studies_campaigns (campaigns_id);
alter table public.case_studies_campaigns enable row level security;
revoke all on public.case_studies_campaigns from anon;
grant select, insert, update, delete on public.case_studies_campaigns to authenticated;
create policy "team members manage case_studies_campaigns" on public.case_studies_campaigns
  for all to authenticated
  using ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)))
  with check ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)));

create table public.case_studies_pillars (
  case_studies_id uuid not null references public.case_studies (id) on delete cascade,
  pillars_icps_id uuid not null references public.pillars_icps (id) on delete cascade,
  primary key (case_studies_id, pillars_icps_id)
);
create index case_studies_pillars_pillars_icps_id_idx on public.case_studies_pillars (pillars_icps_id);
alter table public.case_studies_pillars enable row level security;
revoke all on public.case_studies_pillars from anon;
grant select, insert, update, delete on public.case_studies_pillars to authenticated;
create policy "team members manage case_studies_pillars" on public.case_studies_pillars
  for all to authenticated
  using ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)))
  with check ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)));

create table public.case_studies_assets (
  case_studies_id uuid not null references public.case_studies (id) on delete cascade,
  assets_id uuid not null references public.assets (id) on delete cascade,
  primary key (case_studies_id, assets_id)
);
create index case_studies_assets_assets_id_idx on public.case_studies_assets (assets_id);
alter table public.case_studies_assets enable row level security;
revoke all on public.case_studies_assets from anon;
grant select, insert, update, delete on public.case_studies_assets to authenticated;
create policy "team members manage case_studies_assets" on public.case_studies_assets
  for all to authenticated
  using ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)))
  with check ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)));

create table public.experiments_hooks (
  experiments_id uuid not null references public.experiments (id) on delete cascade,
  hooks_id uuid not null references public.hooks (id) on delete cascade,
  primary key (experiments_id, hooks_id)
);
create index experiments_hooks_hooks_id_idx on public.experiments_hooks (hooks_id);
alter table public.experiments_hooks enable row level security;
revoke all on public.experiments_hooks from anon;
grant select, insert, update, delete on public.experiments_hooks to authenticated;
create policy "team members manage experiments_hooks" on public.experiments_hooks
  for all to authenticated
  using ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)))
  with check ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)));

create table public.research_items_pillars (
  research_items_id uuid not null references public.research_items (id) on delete cascade,
  pillars_icps_id uuid not null references public.pillars_icps (id) on delete cascade,
  primary key (research_items_id, pillars_icps_id)
);
create index research_items_pillars_pillars_icps_id_idx on public.research_items_pillars (pillars_icps_id);
alter table public.research_items_pillars enable row level security;
revoke all on public.research_items_pillars from anon;
grant select, insert, update, delete on public.research_items_pillars to authenticated;
create policy "team members manage research_items_pillars" on public.research_items_pillars
  for all to authenticated
  using ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)))
  with check ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)));

create table public.research_items_linkedin_posts (
  research_items_id uuid not null references public.research_items (id) on delete cascade,
  linkedin_posts_id uuid not null references public.linkedin_posts (id) on delete cascade,
  primary key (research_items_id, linkedin_posts_id)
);
create index research_items_linkedin_posts_linkedin_posts_id_idx on public.research_items_linkedin_posts (linkedin_posts_id);
alter table public.research_items_linkedin_posts enable row level security;
revoke all on public.research_items_linkedin_posts from anon;
grant select, insert, update, delete on public.research_items_linkedin_posts to authenticated;
create policy "team members manage research_items_linkedin_posts" on public.research_items_linkedin_posts
  for all to authenticated
  using ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)))
  with check ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)));

create table public.research_items_website_pages (
  research_items_id uuid not null references public.research_items (id) on delete cascade,
  website_content_id uuid not null references public.website_content (id) on delete cascade,
  primary key (research_items_id, website_content_id)
);
create index research_items_website_pages_website_content_id_idx on public.research_items_website_pages (website_content_id);
alter table public.research_items_website_pages enable row level security;
revoke all on public.research_items_website_pages from anon;
grant select, insert, update, delete on public.research_items_website_pages to authenticated;
create policy "team members manage research_items_website_pages" on public.research_items_website_pages
  for all to authenticated
  using ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)))
  with check ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)));

create table public.prospects_icps (
  prospects_id uuid not null references public.prospects (id) on delete cascade,
  pillars_icps_id uuid not null references public.pillars_icps (id) on delete cascade,
  primary key (prospects_id, pillars_icps_id)
);
create index prospects_icps_pillars_icps_id_idx on public.prospects_icps (pillars_icps_id);
alter table public.prospects_icps enable row level security;
revoke all on public.prospects_icps from anon;
grant select, insert, update, delete on public.prospects_icps to authenticated;
create policy "team members manage prospects_icps" on public.prospects_icps
  for all to authenticated
  using ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)))
  with check ((select coalesce((auth.jwt() -> 'app_metadata' ->> 'team_member')::boolean, false)));
