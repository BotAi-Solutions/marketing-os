// The console's dashboard as text: KPIs, last-N-day metrics, the fill-in checklist and status counts per section, from the same rules as the console.
import type { SupabaseClient } from '@supabase/supabase-js'
import { fromDb } from './errors.ts'
import { DASHBOARD_CONFIG, sectionByKey, statusOf, type DashboardConfig, type RegistrySection } from './registry.ts'
import type { Project } from './workspace.ts'

type Raw = Record<string, unknown>
const PAGE = 1000

export type DashboardData = {
  /** Status (or null) of every record, per visible section. */
  statuses: Map<string, (string | null)[]>
  /** Metrics Log entries whose period starts within the window. */
  metrics: Raw[]
  since: string
}

// Every matching row of one section, paged because the Data API returns at most 1,000 rows per request.
async function allRows(db: SupabaseClient, project: Project, section: RegistrySection, columns: string, periodFrom?: string): Promise<Raw[]> {
  const rows: Raw[] = []
  for (let from = 0; ; from += PAGE) {
    let query = db.from(section.table).select(columns).eq('project_id', project.id)
    if (periodFrom) query = query.gte('period_start', periodFrom)
    const { data, error } = await query.order('id').range(from, from + PAGE - 1)
    if (error) throw fromDb(error)
    const page = data as unknown as Raw[]
    rows.push(...page)
    if (page.length < PAGE) return rows
  }
}

const isoDay = (daysAgo: number, now = new Date()) => new Date(now.getTime() - daysAgo * 86_400_000).toISOString().slice(0, 10)

export async function loadDashboard(db: SupabaseClient, project: Project, visible: readonly RegistrySection[], config: DashboardConfig = DASHBOARD_CONFIG): Promise<DashboardData> {
  const since = isoDay(config.metricsWindowDays)
  const [statusLists, metrics] = await Promise.all([
    Promise.all(
      visible.map(async (s) => {
        const column = s.statusField ?? 'id'
        const rows = await allRows(db, project, s, column)
        return [s.key, rows.map((r) => (s.statusField && typeof r[column] === 'string' ? (r[column] as string) : null))] as const
      }),
    ),
    allRows(db, project, sectionByKey('metrics'), 'period_start, impressions, clicks, leads, spend', since),
  ])
  return { statuses: new Map(statusLists), metrics, since }
}

const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
const percent = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 2 })
const sum = (rows: Raw[], key: string) => rows.reduce((total, r) => total + (typeof r[key] === 'number' ? (r[key] as number) : 0), 0)

export function formatDashboard(projectSlug: string, visible: readonly RegistrySection[], data: DashboardData, config: DashboardConfig = DASHBOARD_CONFIG): string {
  const visibleKeys = new Set(visible.map((s) => s.key))
  const out = [`Marketing OS dashboard for ${projectSlug}, as of ${isoDay(0)}.`, '', 'KPIs:']

  for (const kpi of config.kpis) {
    let count = 0
    for (const [key, matching] of Object.entries(kpi.statuses)) {
      for (const status of data.statuses.get(key) ?? []) if (status === null ? kpi.countsEmpty : matching.includes(status)) count++
    }
    out.push(`- ${kpi.label}: ${count} (${kpi.hint})`)
  }

  const m = data.metrics
  const impressions = sum(m, 'impressions')
  const clicks = sum(m, 'clicks')
  const leads = sum(m, 'leads')
  const spend = sum(m, 'spend')
  out.push(
    '',
    `Last ${config.metricsWindowDays} days (periods starting ${data.since} or later), ${m.length} Metrics Log ${m.length === 1 ? 'entry' : 'entries'}:`,
    `- Impressions ${number.format(impressions)} · Clicks ${number.format(clicks)} · Leads ${number.format(leads)} · Spend ${money.format(spend)}`,
    `- CTR ${impressions ? percent.format(clicks / impressions) : '—'} · Cost per lead ${leads ? money.format(spend / leads) : '—'}`,
  )

  const checklist = config.checklist.filter((c) => visibleKeys.has(c.section))
  const done = checklist.filter((c) => (data.statuses.get(c.section)?.length ?? 0) >= c.target).length
  out.push('', `Set-up checklist: ${done} of ${checklist.length} sections have enough records.`)
  for (const c of checklist) {
    const have = data.statuses.get(c.section)?.length ?? 0
    out.push(`- ${sectionByKey(c.section).plural}: ${have}/${c.target}${have >= c.target ? ' ✓' : ` (${c.target - have} to go)`}`)
  }

  out.push('', 'Status by section:')
  let group = ''
  for (const section of visible) {
    const status = statusOf(section)
    const values = data.statuses.get(section.key) ?? []
    if (section.group !== group) {
      group = section.group
      out.push(`${group}:`)
    }
    const counts = (status?.options ?? []).map((o) => [o, values.filter((v) => v === o).length] as const).filter(([, n]) => n > 0)
    const breakdown = counts.map(([o, n]) => `${n} ${o}`).join(', ')
    out.push(`- ${section.plural} (${section.key}): ${values.length} ${values.length === 1 ? 'record' : 'records'}${breakdown ? `: ${breakdown}` : ''}`)
  }
  return out.join('\n')
}
