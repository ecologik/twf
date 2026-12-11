import { downloadXlsx, type Cell, type Sheet } from '../../lib/xlsx'
import { loadPracticeTypes, type PracticeType } from '../../lib/practices'
import type { FundingData, FundingSource } from './data'
import { inPeriod, periodLabel, periodSlug, type Period } from './PeriodFilter'

type Names = Map<string, string>

/**
 * Download the spending line items in a period as .xlsx: a "Line items"
 * sheet (one row per payment or spend-down) plus totals by source, by
 * practice and by project. `sourceIds` limits it to some sources (one source's page).
 */
export async function exportSpending(data: FundingData, period: Period | null, projectNames: Names, sourceIds?: string[], fileStem = 'TWF funding') {
  const practiceTypes: PracticeType[] = await loadPracticeTypes().catch(() => [])
  const practiceName = new Map(practiceTypes.map((t) => [t.id, t.name]))
  const practiceOf = (x: { project_id: string | null; practice_type?: string | null }) =>
    x.practice_type && practiceName.has(x.practice_type) ? practiceName.get(x.practice_type)! : x.project_id ? 'No practice' : 'Not on a project'
  const sources = data.sources.filter((s) => !sourceIds || sourceIds.includes(s.id))
  const srcById = new Map<string, FundingSource>(sources.map((s) => [s.id, s]))
  const budgetById = new Map(data.budgets.map((b) => [b.id, b]))
  const items = data.spending
    .filter((x) => inPeriod(x.spent_on, period) && srcById.has(budgetById.get(x.budget_id)?.source_id ?? ''))
    .sort((a, b) => (a.spent_on < b.spent_on ? -1 : a.spent_on > b.spent_on ? 1 : 0))

  const total = items.reduce((a, x) => a + x.amount, 0)
  const lines: Cell[][] = items.map((x) => {
    const b = budgetById.get(x.budget_id)!
    const s = srcById.get(b.source_id)!
    return [
      { date: x.spent_on },
      s.code,
      s.name,
      b.label,
      x.project_id ? projectNames.get(x.project_id) ?? 'Project' : 'Not on a project',
      practiceOf(x),
      x.description ?? '',
      { money: x.amount },
      x.author_name ?? '',
    ]
  })
  lines.push(['Total', '', '', '', '', '', `${items.length} ${items.length === 1 ? 'item' : 'items'}`, { money: total }, ''])

  const bySource: Cell[][] = sources.map((s) => {
    const mine = items.filter((x) => budgetById.get(x.budget_id)?.source_id === s.id)
    const v = mine.reduce((a, x) => a + x.amount, 0)
    const onProjects = mine.filter((x) => x.project_id).reduce((a, x) => a + x.amount, 0)
    return [s.code, s.name, s.funder ?? '', { money: onProjects }, { money: v - onProjects }, { money: v }, total ? Math.round((v / total) * 1000) / 10 : 0]
  })
  bySource.push(['Total', '', '', '', '', { money: total }, total ? 100 : 0])

  // By practice: one row per practice (admin list order), a column per source.
  const perPractice = new Map<string, Map<string, number>>()
  for (const x of items) {
    const key = practiceOf(x)
    const sid = budgetById.get(x.budget_id)!.source_id
    const m = perPractice.get(key) ?? new Map<string, number>()
    m.set(sid, (m.get(sid) ?? 0) + x.amount)
    perPractice.set(key, m)
  }
  const practiceOrder = [...practiceTypes.map((t) => t.name), 'No practice', 'Not on a project']
  const byPractice: Cell[][] = practiceOrder
    .filter((n) => perPractice.has(n))
    .map((n) => {
      const m = perPractice.get(n)!
      const v = [...m.values()].reduce((a, x) => a + x, 0)
      return [n, ...sources.map((s) => ({ money: m.get(s.id) ?? 0 }) as Cell), { money: v }, total ? Math.round((v / total) * 1000) / 10 : 0]
    })
  byPractice.push([
    'Total',
    ...sources.map((s) => ({ money: items.filter((x) => budgetById.get(x.budget_id)?.source_id === s.id).reduce((a, x) => a + x.amount, 0) }) as Cell),
    { money: total },
    total ? 100 : 0,
  ])

  const per = new Map<string, Map<string, number>>()
  for (const x of items) {
    const key = x.project_id ?? ''
    const sid = budgetById.get(x.budget_id)!.source_id
    const m = per.get(key) ?? new Map<string, number>()
    m.set(sid, (m.get(sid) ?? 0) + x.amount)
    per.set(key, m)
  }
  const byProject: Cell[][] = [...per.entries()]
    .map(([pid, m]) => ({ name: pid ? projectNames.get(pid) ?? 'Project' : 'Not on a project', m }))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(({ name, m }) => [name, ...sources.map((s) => ({ money: m.get(s.id) ?? 0 }) as Cell), { money: [...m.values()].reduce((a, v) => a + v, 0) }])
  byProject.push(['Total', ...sources.map((s) => ({ money: items.filter((x) => budgetById.get(x.budget_id)?.source_id === s.id).reduce((a, x) => a + x.amount, 0) }) as Cell), { money: total }])

  const sheets: Sheet[] = [
    {
      name: 'Line items',
      columns: [
        { header: 'Date', width: 13 },
        { header: 'Source', width: 9 },
        { header: 'Source name', width: 28 },
        { header: 'Budget', width: 11 },
        { header: 'Project', width: 30 },
        { header: 'Practice', width: 24 },
        { header: 'Description', width: 40 },
        { header: 'Amount', width: 14 },
        { header: 'Entered by', width: 18 },
      ],
      rows: lines,
    },
    {
      name: 'By practice',
      columns: [{ header: 'Practice', width: 28 }, ...sources.map((s) => ({ header: s.code, width: 14 })), { header: 'Total', width: 14 }, { header: 'Share %', width: 9 }],
      rows: byPractice,
    },
    {
      name: 'By project',
      columns: [{ header: 'Project', width: 30 }, ...sources.map((s) => ({ header: s.code, width: 14 })), { header: 'Total', width: 14 }],
      rows: byProject,
    },
  ]
  if (sources.length > 1)
    sheets.splice(1, 0, {
      name: 'By source',
      columns: [
        { header: 'Source', width: 9 },
        { header: 'Name', width: 30 },
        { header: 'Funder', width: 34 },
        { header: 'On projects', width: 14 },
        { header: 'Not on a project', width: 16 },
        { header: 'Expended in period', width: 18 },
        { header: 'Share %', width: 9 },
      ],
      rows: bySource,
    })
  sheets.push({
    name: 'About',
    columns: [{ header: 'Report', width: 22 }, { header: '', width: 60 }],
    rows: [
      ['Period', periodLabel(period)],
      ...(period ? ([['From', { date: period.from }], ['To', { date: period.to }]] as Cell[][]) : []),
      ['Sources', sources.map((s) => s.code).join(', ')],
      ['Exported', { date: new Date().toLocaleDateString('en-CA') }],
      ['Note', 'Spending recorded on project Funding tabs and spend-downs on the Funding pages, by date spent.'],
      ['Practice', 'The practice each payment was put against on the project\'s Funding tab. "No practice" = not put against one yet.'],
    ],
  })
  downloadXlsx(`${fileStem} spending ${periodSlug(period)}`, sheets)
}
