-- Multi-tenancy: projects and memberships, project_id on every table, same-project foreign keys, member-only RLS.

-- Access model: a signed-in user reads and writes a row only when they are a member of its project.
-- Approve someone by inserting into project_members (users cannot write that table themselves).

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null,
  created_at timestamptz not null default now()
);
alter table public.projects enable row level security;
revoke all on public.projects from anon, authenticated;
grant select on public.projects to authenticated;

create table public.project_members (
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'editor' check (role in ('owner', 'editor')),
  created_at timestamptz not null default now(),
  primary key (project_id, user_id)
);
create index project_members_user_id_idx on public.project_members (user_id);
alter table public.project_members enable row level security;
revoke all on public.project_members from anon, authenticated;
grant select on public.project_members to authenticated;

create policy "members see their own memberships" on public.project_members
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy "members see their projects" on public.projects
  for select to authenticated
  using (id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));

insert into public.projects (slug, name) values ('botai-services', 'BotAI Services'), ('kareernxt', 'KareerNXT');

-- Carries existing approvals over: every team_member becomes an owner of both projects.
insert into public.project_members (project_id, user_id, role)
select p.id, u.id, 'owner'
from auth.users u cross join public.projects p
where coalesce((u.raw_app_meta_data ->> 'team_member')::boolean, false);

-- Section tables: existing rows belong to botai-services; (project_id, id) is unique so relations can pin the project.
alter table public.campaigns add column project_id uuid references public.projects (id);
update public.campaigns set project_id = (select id from public.projects where slug = 'botai-services');
alter table public.campaigns alter column project_id set not null;
alter table public.campaigns add constraint campaigns_project_id_id_key unique (project_id, id);
alter table public.pillars_icps add column project_id uuid references public.projects (id);
update public.pillars_icps set project_id = (select id from public.projects where slug = 'botai-services');
alter table public.pillars_icps alter column project_id set not null;
alter table public.pillars_icps add constraint pillars_icps_project_id_id_key unique (project_id, id);
alter table public.hooks add column project_id uuid references public.projects (id);
update public.hooks set project_id = (select id from public.projects where slug = 'botai-services');
alter table public.hooks alter column project_id set not null;
alter table public.hooks add constraint hooks_project_id_id_key unique (project_id, id);
alter table public.ideas add column project_id uuid references public.projects (id);
update public.ideas set project_id = (select id from public.projects where slug = 'botai-services');
alter table public.ideas alter column project_id set not null;
alter table public.ideas add constraint ideas_project_id_id_key unique (project_id, id);
alter table public.experiments add column project_id uuid references public.projects (id);
update public.experiments set project_id = (select id from public.projects where slug = 'botai-services');
alter table public.experiments alter column project_id set not null;
alter table public.experiments add constraint experiments_project_id_id_key unique (project_id, id);
alter table public.case_studies add column project_id uuid references public.projects (id);
update public.case_studies set project_id = (select id from public.projects where slug = 'botai-services');
alter table public.case_studies alter column project_id set not null;
alter table public.case_studies add constraint case_studies_project_id_id_key unique (project_id, id);
alter table public.linkedin_posts add column project_id uuid references public.projects (id);
update public.linkedin_posts set project_id = (select id from public.projects where slug = 'botai-services');
alter table public.linkedin_posts alter column project_id set not null;
alter table public.linkedin_posts add constraint linkedin_posts_project_id_id_key unique (project_id, id);
alter table public.blogs add column project_id uuid references public.projects (id);
update public.blogs set project_id = (select id from public.projects where slug = 'botai-services');
alter table public.blogs alter column project_id set not null;
alter table public.blogs add constraint blogs_project_id_id_key unique (project_id, id);
alter table public.website_content add column project_id uuid references public.projects (id);
update public.website_content set project_id = (select id from public.projects where slug = 'botai-services');
alter table public.website_content alter column project_id set not null;
alter table public.website_content add constraint website_content_project_id_id_key unique (project_id, id);
alter table public.landing_pages add column project_id uuid references public.projects (id);
update public.landing_pages set project_id = (select id from public.projects where slug = 'botai-services');
alter table public.landing_pages alter column project_id set not null;
alter table public.landing_pages add constraint landing_pages_project_id_id_key unique (project_id, id);
alter table public.assets add column project_id uuid references public.projects (id);
update public.assets set project_id = (select id from public.projects where slug = 'botai-services');
alter table public.assets alter column project_id set not null;
alter table public.assets add constraint assets_project_id_id_key unique (project_id, id);
alter table public.prompts add column project_id uuid references public.projects (id);
update public.prompts set project_id = (select id from public.projects where slug = 'botai-services');
alter table public.prompts alter column project_id set not null;
alter table public.prompts add constraint prompts_project_id_id_key unique (project_id, id);
alter table public.metrics_log add column project_id uuid references public.projects (id);
update public.metrics_log set project_id = (select id from public.projects where slug = 'botai-services');
alter table public.metrics_log alter column project_id set not null;
alter table public.metrics_log add constraint metrics_log_project_id_id_key unique (project_id, id);
alter table public.research_items add column project_id uuid references public.projects (id);
update public.research_items set project_id = (select id from public.projects where slug = 'botai-services');
alter table public.research_items alter column project_id set not null;
alter table public.research_items add constraint research_items_project_id_id_key unique (project_id, id);
alter table public.prospects add column project_id uuid references public.projects (id);
update public.prospects set project_id = (select id from public.projects where slug = 'botai-services');
alter table public.prospects alter column project_id set not null;
alter table public.prospects add constraint prospects_project_id_id_key unique (project_id, id);

-- Single relations: a link must point inside the same project; deleting the target clears only the link column.
alter table public.blogs drop constraint blogs_campaign_id_fkey,
  add constraint blogs_campaign_id_fkey foreign key (project_id, campaign_id) references public.campaigns (project_id, id) on delete set null (campaign_id);
alter table public.blogs drop constraint blogs_case_study_id_fkey,
  add constraint blogs_case_study_id_fkey foreign key (project_id, case_study_id) references public.case_studies (project_id, id) on delete set null (case_study_id);
alter table public.blogs drop constraint blogs_experiment_id_fkey,
  add constraint blogs_experiment_id_fkey foreign key (project_id, experiment_id) references public.experiments (project_id, id) on delete set null (experiment_id);
alter table public.blogs drop constraint blogs_hook_id_fkey,
  add constraint blogs_hook_id_fkey foreign key (project_id, hook_id) references public.hooks (project_id, id) on delete set null (hook_id);
alter table public.experiments drop constraint experiments_campaign_id_fkey,
  add constraint experiments_campaign_id_fkey foreign key (project_id, campaign_id) references public.campaigns (project_id, id) on delete set null (campaign_id);
alter table public.ideas drop constraint ideas_campaign_id_fkey,
  add constraint ideas_campaign_id_fkey foreign key (project_id, campaign_id) references public.campaigns (project_id, id) on delete set null (campaign_id);
alter table public.ideas drop constraint ideas_hook_id_fkey,
  add constraint ideas_hook_id_fkey foreign key (project_id, hook_id) references public.hooks (project_id, id) on delete set null (hook_id);
alter table public.landing_pages drop constraint landing_pages_campaign_id_fkey,
  add constraint landing_pages_campaign_id_fkey foreign key (project_id, campaign_id) references public.campaigns (project_id, id) on delete set null (campaign_id);
alter table public.landing_pages drop constraint landing_pages_experiment_id_fkey,
  add constraint landing_pages_experiment_id_fkey foreign key (project_id, experiment_id) references public.experiments (project_id, id) on delete set null (experiment_id);
alter table public.landing_pages drop constraint landing_pages_hook_id_fkey,
  add constraint landing_pages_hook_id_fkey foreign key (project_id, hook_id) references public.hooks (project_id, id) on delete set null (hook_id);
alter table public.linkedin_posts drop constraint linkedin_posts_campaign_id_fkey,
  add constraint linkedin_posts_campaign_id_fkey foreign key (project_id, campaign_id) references public.campaigns (project_id, id) on delete set null (campaign_id);
alter table public.linkedin_posts drop constraint linkedin_posts_case_study_id_fkey,
  add constraint linkedin_posts_case_study_id_fkey foreign key (project_id, case_study_id) references public.case_studies (project_id, id) on delete set null (case_study_id);
alter table public.linkedin_posts drop constraint linkedin_posts_experiment_id_fkey,
  add constraint linkedin_posts_experiment_id_fkey foreign key (project_id, experiment_id) references public.experiments (project_id, id) on delete set null (experiment_id);
alter table public.linkedin_posts drop constraint linkedin_posts_hook_id_fkey,
  add constraint linkedin_posts_hook_id_fkey foreign key (project_id, hook_id) references public.hooks (project_id, id) on delete set null (hook_id);
alter table public.metrics_log drop constraint metrics_log_campaign_id_fkey,
  add constraint metrics_log_campaign_id_fkey foreign key (project_id, campaign_id) references public.campaigns (project_id, id) on delete set null (campaign_id);
alter table public.metrics_log drop constraint metrics_log_experiment_id_fkey,
  add constraint metrics_log_experiment_id_fkey foreign key (project_id, experiment_id) references public.experiments (project_id, id) on delete set null (experiment_id);
alter table public.metrics_log drop constraint metrics_log_landing_page_id_fkey,
  add constraint metrics_log_landing_page_id_fkey foreign key (project_id, landing_page_id) references public.landing_pages (project_id, id) on delete set null (landing_page_id);
alter table public.metrics_log drop constraint metrics_log_linkedin_post_id_fkey,
  add constraint metrics_log_linkedin_post_id_fkey foreign key (project_id, linkedin_post_id) references public.linkedin_posts (project_id, id) on delete set null (linkedin_post_id);
alter table public.metrics_log drop constraint metrics_log_website_page_id_fkey,
  add constraint metrics_log_website_page_id_fkey foreign key (project_id, website_page_id) references public.website_content (project_id, id) on delete set null (website_page_id);
alter table public.prospects drop constraint prospects_campaign_id_fkey,
  add constraint prospects_campaign_id_fkey foreign key (project_id, campaign_id) references public.campaigns (project_id, id) on delete set null (campaign_id);
alter table public.website_content drop constraint website_content_campaign_id_fkey,
  add constraint website_content_campaign_id_fkey foreign key (project_id, campaign_id) references public.campaigns (project_id, id) on delete set null (campaign_id);
alter table public.website_content drop constraint website_content_case_study_id_fkey,
  add constraint website_content_case_study_id_fkey foreign key (project_id, case_study_id) references public.case_studies (project_id, id) on delete set null (case_study_id);
alter table public.website_content drop constraint website_content_experiment_id_fkey,
  add constraint website_content_experiment_id_fkey foreign key (project_id, experiment_id) references public.experiments (project_id, id) on delete set null (experiment_id);

-- Junction tables: carry the project too, so both ends must be in it; deleting either end still removes the link.
alter table public.blogs_assets add column project_id uuid;
update public.blogs_assets j set project_id = r.project_id from public.assets r where r.id = j.assets_id;
alter table public.blogs_assets alter column project_id set not null;
alter table public.blogs_assets
  drop constraint blogs_assets_assets_id_fkey,
  add constraint blogs_assets_assets_id_fkey foreign key (project_id, assets_id) references public.assets (project_id, id) on delete cascade,
  drop constraint blogs_assets_blogs_id_fkey,
  add constraint blogs_assets_blogs_id_fkey foreign key (project_id, blogs_id) references public.blogs (project_id, id) on delete cascade;
alter table public.blogs_pillars add column project_id uuid;
update public.blogs_pillars j set project_id = r.project_id from public.blogs r where r.id = j.blogs_id;
alter table public.blogs_pillars alter column project_id set not null;
alter table public.blogs_pillars
  drop constraint blogs_pillars_blogs_id_fkey,
  add constraint blogs_pillars_blogs_id_fkey foreign key (project_id, blogs_id) references public.blogs (project_id, id) on delete cascade,
  drop constraint blogs_pillars_pillars_icps_id_fkey,
  add constraint blogs_pillars_pillars_icps_id_fkey foreign key (project_id, pillars_icps_id) references public.pillars_icps (project_id, id) on delete cascade;
alter table public.case_studies_assets add column project_id uuid;
update public.case_studies_assets j set project_id = r.project_id from public.assets r where r.id = j.assets_id;
alter table public.case_studies_assets alter column project_id set not null;
alter table public.case_studies_assets
  drop constraint case_studies_assets_assets_id_fkey,
  add constraint case_studies_assets_assets_id_fkey foreign key (project_id, assets_id) references public.assets (project_id, id) on delete cascade,
  drop constraint case_studies_assets_case_studies_id_fkey,
  add constraint case_studies_assets_case_studies_id_fkey foreign key (project_id, case_studies_id) references public.case_studies (project_id, id) on delete cascade;
alter table public.case_studies_campaigns add column project_id uuid;
update public.case_studies_campaigns j set project_id = r.project_id from public.campaigns r where r.id = j.campaigns_id;
alter table public.case_studies_campaigns alter column project_id set not null;
alter table public.case_studies_campaigns
  drop constraint case_studies_campaigns_campaigns_id_fkey,
  add constraint case_studies_campaigns_campaigns_id_fkey foreign key (project_id, campaigns_id) references public.campaigns (project_id, id) on delete cascade,
  drop constraint case_studies_campaigns_case_studies_id_fkey,
  add constraint case_studies_campaigns_case_studies_id_fkey foreign key (project_id, case_studies_id) references public.case_studies (project_id, id) on delete cascade;
alter table public.case_studies_pillars add column project_id uuid;
update public.case_studies_pillars j set project_id = r.project_id from public.case_studies r where r.id = j.case_studies_id;
alter table public.case_studies_pillars alter column project_id set not null;
alter table public.case_studies_pillars
  drop constraint case_studies_pillars_case_studies_id_fkey,
  add constraint case_studies_pillars_case_studies_id_fkey foreign key (project_id, case_studies_id) references public.case_studies (project_id, id) on delete cascade,
  drop constraint case_studies_pillars_pillars_icps_id_fkey,
  add constraint case_studies_pillars_pillars_icps_id_fkey foreign key (project_id, pillars_icps_id) references public.pillars_icps (project_id, id) on delete cascade;
alter table public.experiments_hooks add column project_id uuid;
update public.experiments_hooks j set project_id = r.project_id from public.experiments r where r.id = j.experiments_id;
alter table public.experiments_hooks alter column project_id set not null;
alter table public.experiments_hooks
  drop constraint experiments_hooks_experiments_id_fkey,
  add constraint experiments_hooks_experiments_id_fkey foreign key (project_id, experiments_id) references public.experiments (project_id, id) on delete cascade,
  drop constraint experiments_hooks_hooks_id_fkey,
  add constraint experiments_hooks_hooks_id_fkey foreign key (project_id, hooks_id) references public.hooks (project_id, id) on delete cascade;
alter table public.hooks_pillars add column project_id uuid;
update public.hooks_pillars j set project_id = r.project_id from public.hooks r where r.id = j.hooks_id;
alter table public.hooks_pillars alter column project_id set not null;
alter table public.hooks_pillars
  drop constraint hooks_pillars_hooks_id_fkey,
  add constraint hooks_pillars_hooks_id_fkey foreign key (project_id, hooks_id) references public.hooks (project_id, id) on delete cascade,
  drop constraint hooks_pillars_pillars_icps_id_fkey,
  add constraint hooks_pillars_pillars_icps_id_fkey foreign key (project_id, pillars_icps_id) references public.pillars_icps (project_id, id) on delete cascade;
alter table public.ideas_icps add column project_id uuid;
update public.ideas_icps j set project_id = r.project_id from public.ideas r where r.id = j.ideas_id;
alter table public.ideas_icps alter column project_id set not null;
alter table public.ideas_icps
  drop constraint ideas_icps_ideas_id_fkey,
  add constraint ideas_icps_ideas_id_fkey foreign key (project_id, ideas_id) references public.ideas (project_id, id) on delete cascade,
  drop constraint ideas_icps_pillars_icps_id_fkey,
  add constraint ideas_icps_pillars_icps_id_fkey foreign key (project_id, pillars_icps_id) references public.pillars_icps (project_id, id) on delete cascade;
alter table public.landing_pages_assets add column project_id uuid;
update public.landing_pages_assets j set project_id = r.project_id from public.assets r where r.id = j.assets_id;
alter table public.landing_pages_assets alter column project_id set not null;
alter table public.landing_pages_assets
  drop constraint landing_pages_assets_assets_id_fkey,
  add constraint landing_pages_assets_assets_id_fkey foreign key (project_id, assets_id) references public.assets (project_id, id) on delete cascade,
  drop constraint landing_pages_assets_landing_pages_id_fkey,
  add constraint landing_pages_assets_landing_pages_id_fkey foreign key (project_id, landing_pages_id) references public.landing_pages (project_id, id) on delete cascade;
alter table public.landing_pages_case_studies add column project_id uuid;
update public.landing_pages_case_studies j set project_id = r.project_id from public.case_studies r where r.id = j.case_studies_id;
alter table public.landing_pages_case_studies alter column project_id set not null;
alter table public.landing_pages_case_studies
  drop constraint landing_pages_case_studies_case_studies_id_fkey,
  add constraint landing_pages_case_studies_case_studies_id_fkey foreign key (project_id, case_studies_id) references public.case_studies (project_id, id) on delete cascade,
  drop constraint landing_pages_case_studies_landing_pages_id_fkey,
  add constraint landing_pages_case_studies_landing_pages_id_fkey foreign key (project_id, landing_pages_id) references public.landing_pages (project_id, id) on delete cascade;
alter table public.landing_pages_pillars add column project_id uuid;
update public.landing_pages_pillars j set project_id = r.project_id from public.landing_pages r where r.id = j.landing_pages_id;
alter table public.landing_pages_pillars alter column project_id set not null;
alter table public.landing_pages_pillars
  drop constraint landing_pages_pillars_landing_pages_id_fkey,
  add constraint landing_pages_pillars_landing_pages_id_fkey foreign key (project_id, landing_pages_id) references public.landing_pages (project_id, id) on delete cascade,
  drop constraint landing_pages_pillars_pillars_icps_id_fkey,
  add constraint landing_pages_pillars_pillars_icps_id_fkey foreign key (project_id, pillars_icps_id) references public.pillars_icps (project_id, id) on delete cascade;
alter table public.linkedin_posts_assets add column project_id uuid;
update public.linkedin_posts_assets j set project_id = r.project_id from public.assets r where r.id = j.assets_id;
alter table public.linkedin_posts_assets alter column project_id set not null;
alter table public.linkedin_posts_assets
  drop constraint linkedin_posts_assets_assets_id_fkey,
  add constraint linkedin_posts_assets_assets_id_fkey foreign key (project_id, assets_id) references public.assets (project_id, id) on delete cascade,
  drop constraint linkedin_posts_assets_linkedin_posts_id_fkey,
  add constraint linkedin_posts_assets_linkedin_posts_id_fkey foreign key (project_id, linkedin_posts_id) references public.linkedin_posts (project_id, id) on delete cascade;
alter table public.linkedin_posts_pillars add column project_id uuid;
update public.linkedin_posts_pillars j set project_id = r.project_id from public.linkedin_posts r where r.id = j.linkedin_posts_id;
alter table public.linkedin_posts_pillars alter column project_id set not null;
alter table public.linkedin_posts_pillars
  drop constraint linkedin_posts_pillars_linkedin_posts_id_fkey,
  add constraint linkedin_posts_pillars_linkedin_posts_id_fkey foreign key (project_id, linkedin_posts_id) references public.linkedin_posts (project_id, id) on delete cascade,
  drop constraint linkedin_posts_pillars_pillars_icps_id_fkey,
  add constraint linkedin_posts_pillars_pillars_icps_id_fkey foreign key (project_id, pillars_icps_id) references public.pillars_icps (project_id, id) on delete cascade;
alter table public.prospects_icps add column project_id uuid;
update public.prospects_icps j set project_id = r.project_id from public.pillars_icps r where r.id = j.pillars_icps_id;
alter table public.prospects_icps alter column project_id set not null;
alter table public.prospects_icps
  drop constraint prospects_icps_pillars_icps_id_fkey,
  add constraint prospects_icps_pillars_icps_id_fkey foreign key (project_id, pillars_icps_id) references public.pillars_icps (project_id, id) on delete cascade,
  drop constraint prospects_icps_prospects_id_fkey,
  add constraint prospects_icps_prospects_id_fkey foreign key (project_id, prospects_id) references public.prospects (project_id, id) on delete cascade;
alter table public.research_items_linkedin_posts add column project_id uuid;
update public.research_items_linkedin_posts j set project_id = r.project_id from public.linkedin_posts r where r.id = j.linkedin_posts_id;
alter table public.research_items_linkedin_posts alter column project_id set not null;
alter table public.research_items_linkedin_posts
  drop constraint research_items_linkedin_posts_linkedin_posts_id_fkey,
  add constraint research_items_linkedin_posts_linkedin_posts_id_fkey foreign key (project_id, linkedin_posts_id) references public.linkedin_posts (project_id, id) on delete cascade,
  drop constraint research_items_linkedin_posts_research_items_id_fkey,
  add constraint research_items_linkedin_posts_research_items_id_fkey foreign key (project_id, research_items_id) references public.research_items (project_id, id) on delete cascade;
alter table public.research_items_pillars add column project_id uuid;
update public.research_items_pillars j set project_id = r.project_id from public.pillars_icps r where r.id = j.pillars_icps_id;
alter table public.research_items_pillars alter column project_id set not null;
alter table public.research_items_pillars
  drop constraint research_items_pillars_pillars_icps_id_fkey,
  add constraint research_items_pillars_pillars_icps_id_fkey foreign key (project_id, pillars_icps_id) references public.pillars_icps (project_id, id) on delete cascade,
  drop constraint research_items_pillars_research_items_id_fkey,
  add constraint research_items_pillars_research_items_id_fkey foreign key (project_id, research_items_id) references public.research_items (project_id, id) on delete cascade;
alter table public.research_items_website_pages add column project_id uuid;
update public.research_items_website_pages j set project_id = r.project_id from public.research_items r where r.id = j.research_items_id;
alter table public.research_items_website_pages alter column project_id set not null;
alter table public.research_items_website_pages
  drop constraint research_items_website_pages_research_items_id_fkey,
  add constraint research_items_website_pages_research_items_id_fkey foreign key (project_id, research_items_id) references public.research_items (project_id, id) on delete cascade,
  drop constraint research_items_website_pages_website_content_id_fkey,
  add constraint research_items_website_pages_website_content_id_fkey foreign key (project_id, website_content_id) references public.website_content (project_id, id) on delete cascade;
alter table public.website_content_assets add column project_id uuid;
update public.website_content_assets j set project_id = r.project_id from public.assets r where r.id = j.assets_id;
alter table public.website_content_assets alter column project_id set not null;
alter table public.website_content_assets
  drop constraint website_content_assets_assets_id_fkey,
  add constraint website_content_assets_assets_id_fkey foreign key (project_id, assets_id) references public.assets (project_id, id) on delete cascade,
  drop constraint website_content_assets_website_content_id_fkey,
  add constraint website_content_assets_website_content_id_fkey foreign key (project_id, website_content_id) references public.website_content (project_id, id) on delete cascade;
alter table public.website_content_pillars add column project_id uuid;
update public.website_content_pillars j set project_id = r.project_id from public.pillars_icps r where r.id = j.pillars_icps_id;
alter table public.website_content_pillars alter column project_id set not null;
alter table public.website_content_pillars
  drop constraint website_content_pillars_pillars_icps_id_fkey,
  add constraint website_content_pillars_pillars_icps_id_fkey foreign key (project_id, pillars_icps_id) references public.pillars_icps (project_id, id) on delete cascade,
  drop constraint website_content_pillars_website_content_id_fkey,
  add constraint website_content_pillars_website_content_id_fkey foreign key (project_id, website_content_id) references public.website_content (project_id, id) on delete cascade;

-- Replaces the team-wide policies with project-member policies on all 34 tables.
drop policy "team members manage campaigns" on public.campaigns;
create policy "project members manage campaigns" on public.campaigns
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));
drop policy "team members manage pillars_icps" on public.pillars_icps;
create policy "project members manage pillars_icps" on public.pillars_icps
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));
drop policy "team members manage hooks" on public.hooks;
create policy "project members manage hooks" on public.hooks
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));
drop policy "team members manage ideas" on public.ideas;
create policy "project members manage ideas" on public.ideas
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));
drop policy "team members manage experiments" on public.experiments;
create policy "project members manage experiments" on public.experiments
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));
drop policy "team members manage case_studies" on public.case_studies;
create policy "project members manage case_studies" on public.case_studies
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));
drop policy "team members manage linkedin_posts" on public.linkedin_posts;
create policy "project members manage linkedin_posts" on public.linkedin_posts
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));
drop policy "team members manage blogs" on public.blogs;
create policy "project members manage blogs" on public.blogs
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));
drop policy "team members manage website_content" on public.website_content;
create policy "project members manage website_content" on public.website_content
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));
drop policy "team members manage landing_pages" on public.landing_pages;
create policy "project members manage landing_pages" on public.landing_pages
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));
drop policy "team members manage assets" on public.assets;
create policy "project members manage assets" on public.assets
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));
drop policy "team members manage prompts" on public.prompts;
create policy "project members manage prompts" on public.prompts
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));
drop policy "team members manage metrics_log" on public.metrics_log;
create policy "project members manage metrics_log" on public.metrics_log
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));
drop policy "team members manage research_items" on public.research_items;
create policy "project members manage research_items" on public.research_items
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));
drop policy "team members manage prospects" on public.prospects;
create policy "project members manage prospects" on public.prospects
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));
drop policy "team members manage blogs_assets" on public.blogs_assets;
create policy "project members manage blogs_assets" on public.blogs_assets
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));
drop policy "team members manage blogs_pillars" on public.blogs_pillars;
create policy "project members manage blogs_pillars" on public.blogs_pillars
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));
drop policy "team members manage case_studies_assets" on public.case_studies_assets;
create policy "project members manage case_studies_assets" on public.case_studies_assets
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));
drop policy "team members manage case_studies_campaigns" on public.case_studies_campaigns;
create policy "project members manage case_studies_campaigns" on public.case_studies_campaigns
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));
drop policy "team members manage case_studies_pillars" on public.case_studies_pillars;
create policy "project members manage case_studies_pillars" on public.case_studies_pillars
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));
drop policy "team members manage experiments_hooks" on public.experiments_hooks;
create policy "project members manage experiments_hooks" on public.experiments_hooks
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));
drop policy "team members manage hooks_pillars" on public.hooks_pillars;
create policy "project members manage hooks_pillars" on public.hooks_pillars
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));
drop policy "team members manage ideas_icps" on public.ideas_icps;
create policy "project members manage ideas_icps" on public.ideas_icps
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));
drop policy "team members manage landing_pages_assets" on public.landing_pages_assets;
create policy "project members manage landing_pages_assets" on public.landing_pages_assets
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));
drop policy "team members manage landing_pages_case_studies" on public.landing_pages_case_studies;
create policy "project members manage landing_pages_case_studies" on public.landing_pages_case_studies
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));
drop policy "team members manage landing_pages_pillars" on public.landing_pages_pillars;
create policy "project members manage landing_pages_pillars" on public.landing_pages_pillars
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));
drop policy "team members manage linkedin_posts_assets" on public.linkedin_posts_assets;
create policy "project members manage linkedin_posts_assets" on public.linkedin_posts_assets
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));
drop policy "team members manage linkedin_posts_pillars" on public.linkedin_posts_pillars;
create policy "project members manage linkedin_posts_pillars" on public.linkedin_posts_pillars
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));
drop policy "team members manage prospects_icps" on public.prospects_icps;
create policy "project members manage prospects_icps" on public.prospects_icps
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));
drop policy "team members manage research_items_linkedin_posts" on public.research_items_linkedin_posts;
create policy "project members manage research_items_linkedin_posts" on public.research_items_linkedin_posts
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));
drop policy "team members manage research_items_pillars" on public.research_items_pillars;
create policy "project members manage research_items_pillars" on public.research_items_pillars
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));
drop policy "team members manage research_items_website_pages" on public.research_items_website_pages;
create policy "project members manage research_items_website_pages" on public.research_items_website_pages
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));
drop policy "team members manage website_content_assets" on public.website_content_assets;
create policy "project members manage website_content_assets" on public.website_content_assets
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));
drop policy "team members manage website_content_pillars" on public.website_content_pillars;
create policy "project members manage website_content_pillars" on public.website_content_pillars
  for all to authenticated
  using (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())))
  with check (project_id in (select pm.project_id from public.project_members pm where pm.user_id = (select auth.uid())));
