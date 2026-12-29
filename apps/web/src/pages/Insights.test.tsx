import { describe, expect, it } from 'vitest'
import { renderToString } from 'react-dom/server'
import { QueryClientProvider } from '@tanstack/react-query'
import { createQueryClient } from '../services/queryClient'
import { insightsQueries } from '../services/queries'
import type { BehaviorReport, InsightStats, InsightsOverview, ReportSummary, StatsHorizon } from '../types/insights'
import { newBehaviors } from '../utils/insights'
import { demoReport, demoStats, figures, overview } from '../utils/insights.fixtures'
import BehaviorCard from '../components/insights/BehaviorCard'
import type { JournalEntry } from '../types/journal'
import { InsightsView, type Pane } from './Insights'

const noop = () => {}
type Options = Partial<{
  unreachable: boolean
  aiOff: boolean
  pane: Pane
  archive: boolean
  hasOlder: boolean
  activeReport: BehaviorReport | undefined
  stats: InsightStats | undefined
  statsLoading: boolean
  statsError: boolean
  horizon: StatsHorizon
  todayDay: string
  dismissedDay: string | null
}>

const render = (state: InsightsOverview | undefined, options: Options = {}) => {
  const client = createQueryClient()
  client.setQueryData(insightsQueries.behaviorReport(demoReport.day).queryKey, demoReport)
  const activeReport = 'activeReport' in options ? options.activeReport : (state?.reports.length ? demoReport : undefined)
  const stats = 'stats' in options ? options.stats : demoStats
  return renderToString(
    <QueryClientProvider client={client}>
      <InsightsView
        overview={state}
        activeReport={activeReport}
        stats={stats}
        statsLoading={options.statsLoading ?? false}
        statsError={options.statsError ?? false}
        horizon={options.horizon ?? 'SINCE_ENTRY'}
        aiOff={options.aiOff ?? false}
        unreachable={options.unreachable ?? false}
        loading={false}
        pane={options.pane ?? null}
        archive={options.archive ?? false}
        reports={state?.reports ?? []}
        visibleReports={10}
        hasOlder={options.hasOlder ?? false}
        loadingOlder={false}
        olderError={false}
        entries={undefined}
        todayDay={options.todayDay ?? '2026-10-31'}
        dismissedDay={options.dismissedDay ?? null}
        onHorizon={noop}
        onOpen={noop}
        onPaneIndex={noop}
        onClosePane={noop}
        onArchive={noop}
        onShowOlder={noop}
        onOpenEntry={noop}
      />
    </QueryClientProvider>,
  )
}

const card = (index: number): Pane => ({ kind: 'report', day: demoReport.day, index })
const text = (html: string) => html.replace(/<!-- -->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
const summary = (day: string, kinds: [string, number][]): ReportSummary => ({
  day,
  generatedAt: `${day}T15:00:00Z`,
  behaviors: kinds.map(([kind, decisions]) => ({ kind, subject: null, figures: figures({ decisions }) })),
})

describe('insights overview and morning-after reports', () => {
  it('never offers a manual Generate button and renders backed behaviors alongside entry patterns', () => {
    const html = text(render(overview()))
    expect(html).not.toContain('Generate report')
    expect(html).toContain('Backed behaviors')
    expect(html).toContain('Buying because the price was moving')
    expect(html).toContain('Momentum chasing')
    expect(html).toContain('+$1,240 +8.4%')
    expect(html).toContain('Performance by entry type')
    expect(html).toContain('Performance by tag')
    expect(html).toContain('Entries by associated behavior')
  })

  it('displays the morning callout only when today’s report found new behaviors or new backing decisions', () => {
    const state = overview({
      reports: [
        ...overview().reports,
        summary('2026-10-16', [['price_action', 4], ['no_plan', 3]]),
      ],
    })
    // on the morning the changed report landed (2026-10-30), the callout appears
    const morningHtml = text(render(state, { todayDay: '2026-10-30' }))
    expect(morningHtml).toContain('Morning check complete: 3 new behaviors found, 1 behavior updated with new decisions')
    expect(morningHtml).toContain('Review report')

    // once reviewed/dismissed, or on a later day with no new report, the callout is hidden
    expect(text(render(state, { todayDay: '2026-10-30', dismissedDay: '2026-10-30' }))).not.toContain('Morning check complete')
    expect(text(render(state, { todayDay: '2026-10-31' }))).not.toContain('Morning check complete')

    // if today's snapshot had the exact same behaviors and decision counts as the prior report, no callout is shown
    const unchangedToday = overview({
      reports: [
        summary('2026-10-30', [['price_action', 4]]),
        summary('2026-10-29', [['price_action', 4]]),
      ],
    })
    expect(text(render(unchangedToday, { todayDay: '2026-10-30', activeReport: undefined }))).not.toContain('Morning check complete')
  })

  it('counts a behavior as new when the report before didn’t have it, and everything in a first report', () => {
    const latest = summary('2026-10-30', [['run_up', 3], ['fomo', 3], ['news_drift', 3]])
    expect(newBehaviors(latest, summary('2026-10-16', [['run_up', 3]])).map(b => b.kind)).toEqual(['fomo'])
    expect(newBehaviors(latest, undefined).map(b => b.kind)).toEqual(['run_up', 'fomo'])
  })

  it('leaves what is still forming to the full report', () => {
    const html = text(render(overview({
      reports: [],
      lastRun: { outcome: 'EMPTY', at: '2026-10-30T12:00:00Z', needs: [{ kind: 'fomo', subject: null, more: 2, reason: 'ENTRIES' }] },
    }), { activeReport: undefined }))
    expect(html).toContain('No recurring behavior stands out yet')
    expect(html).not.toContain('Still forming')
    expect(html).not.toContain('Write about 2 more trades')
  })

  it('hides the report section when hindsight is off while keeping deterministic entry patterns up', () => {
    const offHtml = text(render(undefined, { aiOff: true }))
    expect(offHtml).not.toContain('Backed behaviors')
    expect(offHtml).toContain('Performance by entry type')
    expect(offHtml).toContain('Buy 1 of 2 positive +4.5%')
    expect(offHtml).toContain('Sell 1 of 1 favorable +8.0%')
  })

  it('keeps entry patterns available when hindsight is temporarily unreachable', () => {
    const html = text(render(undefined, { unreachable: true }))
    expect(html).toContain('Behavior reports can’t be reached right now. Your entry patterns below remain available.')
    expect(html).toContain('Performance by entry type')
    expect(html).toContain('#momentum')
  })

  it('switches entry performance between since-entry and 30-day windows and links associated behaviors', () => {
    const sinceHtml = text(render(overview(), { horizon: 'SINCE_ENTRY' }))
    expect(sinceHtml).toContain('Buy 1 of 2 positive +4.5%')
    expect(sinceHtml).toContain('Sell 1 of 1 favorable +8.0%')
    expect(sinceHtml).not.toContain('loss avoided')
    expect(sinceHtml).not.toContain('Feeling uneasy, taking a little off the table')
    expect(sinceHtml).toContain('Behaviors: Momentum chasing')
    expect(sinceHtml).toContain('#momentum 1 of 2 positive +4.5%')
    expect(sinceHtml).toContain('Entries by associated behavior Buying because the price was moving Momentum chasing')
    expect(sinceHtml).not.toContain('Undocumented trades')

    const days30Html = text(render(overview(), { horizon: 'DAYS_30' }))
    expect(days30Html).toContain('Buy 1 of 1 positive +6.0%')
    expect(days30Html).toContain('No tagged entries have 30 days of price history yet.')
  })
})

describe('earlier reports', () => {
  it('collapses duplicate unchanged snapshots and marks behaviors new since the prior distinct report', () => {
    const state = overview({
      reports: [
        ...overview().reports,
        // an identical snapshot on Oct 31 should collapse away
        { ...overview().reports[0], day: '2026-10-31', generatedAt: '2026-10-31T08:00:00Z' },
        summary('2026-10-16', [['price_action', 4], ['no_plan', 3]]),
      ].sort((a, b) => b.day.localeCompare(a.day)),
    })
    const raw = render(state, { archive: true, hasOlder: true })
    expect(raw).toContain('placeholder="Search behaviors…"')
    const html = text(raw)
    expect(html).not.toContain('Saturday, Oct 31, 2026')
    expect(html).toContain('Friday, Oct 30, 2026 Momentum chasing Emotional decisions new Concentration risk new Position sizing new 4 behaviors')
    expect(html).toContain('Friday, Oct 16, 2026 Momentum chasing No exit plan 2 behaviors')
    expect(html).toContain('Show more')
  })

  it('lists ten reports and offers more only when there are more', () => {
    const reports = (count: number) => Array.from({ length: count }, (_, i) =>
      summary(`2026-10-${30 - i}`, [['price_action', 40 - i]]))
    const eleven = render(overview({ reports: reports(11) }), { archive: true })
    expect(eleven.match(/<li/g)).toHaveLength(10)
    expect(eleven).toContain('Show more')
    const ten = render(overview({ reports: reports(10) }), { archive: true })
    expect(ten.match(/<li/g)).toHaveLength(10)
    expect(ten).not.toContain('Show more')
  })
})

describe('report view', () => {
  it('fills the Insights area with every card in a row, the current one shown, and circular arrows', () => {
    const html = render(overview(), { pane: card(1) })
    expect(html).toMatch(/class="fixed z-30/)
    expect(text(html)).toContain('Friday, Oct 30, 2026 2 of 4')
    expect(html).toContain('translateX(-100%)')
    expect(html.match(/aria-hidden="false"/g)).toHaveLength(1)
    expect(html.match(/aria-hidden="true" class="h-full w-full/g)).toHaveLength(4)
    expect(html).toMatch(/aria-label="Previous behavior"[^>]*rounded-full/)
    expect(html).toMatch(/aria-label="Next behavior"/)
    expect(text(html)).not.toMatch(/\b(Previous|Next)\b(?! behavior)/)
    expect(html).toContain('← Back')
  })

  it('leads from the last behavior to a closing page', () => {
    const html = render(overview(), { pane: card(3) })
    expect(text(html)).toContain('4 of 4')
    expect(html).toMatch(/aria-label="End of report"/)
    expect(html).not.toMatch(/aria-label="End of report"[^>]*\sdisabled=""/)
  })

  it('ends on a page saying to check back, with a way back, then what is still forming', () => {
    const html = render(overview(), { pane: card(4) })
    const words = text(html)
    expect(html).toContain('translateX(-400%)')
    expect(words).not.toMatch(/\d of 4/)
    expect(words).toContain('Check back tomorrow Return Still forming Buying without an exit plan Write about 2 more trades')
    expect(html).toMatch(/aria-label="End of report"[^>]*\sdisabled=""/)
  })

  it('uses no "·" anywhere on the page or open pane', () => {
    expect(render(overview(), { todayDay: '2026-10-30' })).not.toContain('·')
    for (const index of [0, 1, 2, 3, 4]) expect(render(overview(), { pane: card(index) })).not.toContain('·')
  })
})

describe('behavior card', () => {
  const [priceAction, anxious, concentration, sizing] = demoReport.behaviors
  const entry = (id: number, timestamp: string): JournalEntry => ({
    id, timestamp, entryType: 'BUY', body: '', ticker: null, priceSnapshot: null, tags: [],
  })
  const renderCard = (index: number, entries?: JournalEntry[]) => {
    const behavior = [priceAction, anxious, concentration, sizing][index]
    return renderToString(
      <QueryClientProvider client={createQueryClient()}>
        <BehaviorCard behavior={behavior} report={demoReport} titleId="t" entries={entries} onOpenEntry={noop} />
      </QueryClientProvider>,
    )
  }

  it('shows results against the baseline, the observation, quotes and a question', () => {
    const html = renderCard(0)
    const words = text(html)
    expect(words).toContain('Buying because the price was moving')
    expect(words).toContain('These 5 decisions +$1,240 +8.4% 4 of 5 gained Total +$1,240 , average return +8.4% Average per decision +$248')
    expect(words).toContain('Your other 6 decisions +$2,210 +12.1% 4 of 5 gained, 1 not known yet')
    expect(html.match(/<details class="group\/row">/g)).toHaveLength(2)
    expect(words).toContain('Since your report on Oct 27: 1 new decision')
    expect(html).toContain('It keeps going up, I don’t want to be left behind')
    expect(html).toContain('Entry deleted')
    expect(html).not.toContain('removed words')
    expect(words).toContain('What would you have needed to see')
  })

  it('ends with the evidence, then the reactions and a note', () => {
    const html = renderCard(0, [entry(21, '2026-10-16T15:00:00Z')])
    const at = (s: string) => html.indexOf(s)
    expect(at('Evidence')).toBeGreaterThan(at('A question to consider'))
    expect(at('This fits')).toBeGreaterThan(at('Evidence'))
    expect(at('Write about this')).toBeGreaterThan(at('Evidence'))
    expect(html).toContain('aria-label="Oct 16, 2026: 1 entry quoted"')
    expect(text(html)).toContain('Oct')
  })

  it('says when no entries are behind a behavior', () => {
    expect(renderCard(2, [entry(21, '2026-10-16T15:00:00Z')])).toContain('No journal entries quoted for this one.')
  })

  it('shows a group without outcomes as not known yet, never as gains of all decisions', () => {
    const words = text(renderCard(1))
    expect(words).toContain('These 4 decisions Not known yet None of these has a later price yet')
    expect(words).not.toMatch(/of 4 gained/)
  })

  it('keeps a behavior’s figures when hindsight left out its text', () => {
    const html = renderCard(2)
    expect(text(html)).toContain('In a bad month (about 1 in 20), this could be about −$1,840')
    expect(html).not.toContain('A question to consider')
  })

  it('shows the saved reaction', () => {
    expect(renderCard(3)).toMatch(/aria-pressed="true"[^>]*>This fits</)
  })
})
