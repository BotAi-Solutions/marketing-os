-- Rewrites the team-member policies to call (select auth.jwt()) directly, the form the Supabase advisor recognizes as evaluated once per query.

alter policy "team members manage campaigns" on public.campaigns
  using (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false))
  with check (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false));

alter policy "team members manage pillars_icps" on public.pillars_icps
  using (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false))
  with check (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false));

alter policy "team members manage hooks" on public.hooks
  using (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false))
  with check (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false));

alter policy "team members manage ideas" on public.ideas
  using (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false))
  with check (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false));

alter policy "team members manage experiments" on public.experiments
  using (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false))
  with check (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false));

alter policy "team members manage case_studies" on public.case_studies
  using (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false))
  with check (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false));

alter policy "team members manage linkedin_posts" on public.linkedin_posts
  using (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false))
  with check (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false));

alter policy "team members manage blogs" on public.blogs
  using (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false))
  with check (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false));

alter policy "team members manage website_content" on public.website_content
  using (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false))
  with check (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false));

alter policy "team members manage landing_pages" on public.landing_pages
  using (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false))
  with check (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false));

alter policy "team members manage assets" on public.assets
  using (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false))
  with check (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false));

alter policy "team members manage prompts" on public.prompts
  using (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false))
  with check (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false));

alter policy "team members manage metrics_log" on public.metrics_log
  using (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false))
  with check (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false));

alter policy "team members manage research_items" on public.research_items
  using (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false))
  with check (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false));

alter policy "team members manage prospects" on public.prospects
  using (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false))
  with check (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false));

alter policy "team members manage hooks_pillars" on public.hooks_pillars
  using (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false))
  with check (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false));

alter policy "team members manage ideas_icps" on public.ideas_icps
  using (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false))
  with check (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false));

alter policy "team members manage linkedin_posts_pillars" on public.linkedin_posts_pillars
  using (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false))
  with check (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false));

alter policy "team members manage linkedin_posts_assets" on public.linkedin_posts_assets
  using (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false))
  with check (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false));

alter policy "team members manage blogs_pillars" on public.blogs_pillars
  using (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false))
  with check (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false));

alter policy "team members manage blogs_assets" on public.blogs_assets
  using (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false))
  with check (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false));

alter policy "team members manage website_content_pillars" on public.website_content_pillars
  using (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false))
  with check (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false));

alter policy "team members manage website_content_assets" on public.website_content_assets
  using (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false))
  with check (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false));

alter policy "team members manage landing_pages_case_studies" on public.landing_pages_case_studies
  using (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false))
  with check (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false));

alter policy "team members manage landing_pages_pillars" on public.landing_pages_pillars
  using (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false))
  with check (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false));

alter policy "team members manage landing_pages_assets" on public.landing_pages_assets
  using (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false))
  with check (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false));

alter policy "team members manage case_studies_campaigns" on public.case_studies_campaigns
  using (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false))
  with check (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false));

alter policy "team members manage case_studies_pillars" on public.case_studies_pillars
  using (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false))
  with check (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false));

alter policy "team members manage case_studies_assets" on public.case_studies_assets
  using (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false))
  with check (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false));

alter policy "team members manage experiments_hooks" on public.experiments_hooks
  using (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false))
  with check (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false));

alter policy "team members manage research_items_pillars" on public.research_items_pillars
  using (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false))
  with check (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false));

alter policy "team members manage research_items_linkedin_posts" on public.research_items_linkedin_posts
  using (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false))
  with check (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false));

alter policy "team members manage research_items_website_pages" on public.research_items_website_pages
  using (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false))
  with check (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false));

alter policy "team members manage prospects_icps" on public.prospects_icps
  using (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false))
  with check (coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'team_member')::boolean, false));

