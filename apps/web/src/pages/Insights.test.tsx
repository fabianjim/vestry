import { describe, expect, it } from 'vitest'
import { renderToString } from 'react-dom/server'
import { QueryClientProvider } from '@tanstack/react-query'
import { createQueryClient } from '../services/queryClient'
import { insightsQueries } from '../services/queries'
import type { EntryResult, HorizonStats, InsightStats, InsightsOverview, StatsHorizon } from '../types/insights'
import { demoReport, overview } from '../utils/insights.fixtures'
import BehaviorCard from '../components/insights/BehaviorCard'
import type { JournalEntry } from '../types/journal'
import { InsightsView, type Pane } from './Insights'

const noop = () => {}
type Options = Partial<{ unreachable: boolean; aiOff: boolean; isDemo: boolean; demoGenerated: boolean; pane: Pane; generating: boolean; generateError: string; hasOlder: boolean; stats: InsightStats; horizon: StatsHorizon }>

const render = (state: InsightsOverview | undefined, options: Options = {}) => {
  const client = createQueryClient()
  client.setQueryData(insightsQueries.behaviorReport(demoReport.day).queryKey, demoReport)
  return renderToString(
    <QueryClientProvider client={client}>
      <InsightsView overview={state} aiOff={options.aiOff ?? false} unreachable={options.unreachable ?? false} loading={false}
        stats={options.stats} statsError={false} horizon={options.horizon ?? 'sinceEntry'} onHorizon={noop} isDemo={options.isDemo ?? false} demoGenerated={options.demoGenerated ?? false}
        pane={options.pane ?? null} generating={options.generating ?? false} generateError={options.generateError ?? null}
        reports={state?.reports ?? []} hasOlder={options.hasOlder ?? false} loadingOlder={false} olderError={false}
        entries={undefined}
        onGenerate={noop} onOpen={noop} onPaneIndex={noop} onClosePane={noop} onShowOlder={noop} onOpenEntry={noop} />
    </QueryClientProvider>,
  )
}
const card = (index: number): Pane => ({ kind: 'report', day: demoReport.day, index })
const text = (html: string) => html.replace(/<!-- -->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

describe('Insights page states', () => {
  it('offers Generate before the first report', () => {
    const html = render(overview({ reports: [], canGenerate: true, blockedReason: null }))
    expect(html).toContain('>Generate report<')
    expect(html).toContain('No reports yet.')
    expect(html).not.toContain('Open latest report')
  })

  it('opens the latest report with a reason when Generate is gated', () => {
    expect(text(render(overview()))).toContain('Updated today View current report')
    expect(text(render(overview({ blockedReason: 'NOTHING_NEW' })))).toContain('Nothing new since Oct 30')
  })

  it('lists the latest report’s behaviors on the page, unknown results included, and skips unknown kinds', () => {
    const html = text(render(overview(), { hasOlder: true }))
    expect(html).toContain('Latest report Friday, Oct 30, 2026')
    expect(html).toContain('Buying because the price was moving Momentum chasing +$1,240 4 of 5 gained')
    expect(html).toContain('Decisions where you wrote about feeling anxious Emotional decisions Not known yet')
    expect(html).toContain('Your largest buys Position sizing −$420')
    expect(html).not.toContain('news_drift')
    expect(html).toContain('Earlier reports Show older reports')
  })

  it('folds earlier reports away, each opening at its first behavior', () => {
    const older = { day: '2026-10-16', generatedAt: '2026-10-16T15:00:00Z', behaviors: [] }
    const state = overview()
    const html = render({ ...state, reports: [...state.reports, older] })
    expect(html).toContain('<details class="group mt-3">')
    expect(html).not.toMatch(/<details[^>]*\sopen/)
    expect(text(html)).toContain('Friday, Oct 16, 2026 0 behaviors')
    // a single report with nothing older has no earlier list
    expect(render(overview())).not.toContain('Earlier reports')
  })

  it('says a failed day is used, and that nothing was lost', () => {
    const html = render(overview({ status: 'FAILED_TODAY', blockedReason: 'FAILED_TODAY' }))
    expect(html).toContain('generate again tomorrow')
    expect(html).toContain('View current report')
  })

  it('lists what is still forming when a run found nothing that qualifies', () => {
    const html = text(render(overview({
      reports: [], blockedReason: 'UPDATED_TODAY',
      lastRun: { outcome: 'EMPTY', at: '2026-10-30T12:00:00Z', needs: [{ kind: 'fomo', subject: null, more: 2, reason: 'ENTRIES' }] },
    })))
    expect(html).toContain('Nothing stands out yet')
    expect(html).toContain('Buying so as not to miss out Write about 2 more trades')
  })

  it('keeps the rest of Vestry usable when hindsight or vestry is unreachable', () => {
    expect(render(overview({ unavailable: true, reports: [] }))).toContain('Reports can’t be reached right now')
    expect(render(undefined, { unreachable: true })).toContain('Reports can’t be reached right now')
  })

  it('has no About column or intro', () => {
    const html = render(overview())
    expect(html).not.toContain('About Insights')
    expect(html).not.toContain('A short report on habits')
  })

  it('shows only your numbers when hindsight is off', () => {
    const html = text(render(undefined, { aiOff: true, stats }))
    expect(html).toContain('Insights')
    expect(html).toContain('Your numbers')
    expect(html).not.toContain('Generate report')
    expect(html).not.toContain('Latest report')
    expect(html).not.toContain('In your Oct 30 report')
    expect(html).not.toContain('can’t be reached')
  })

  it('plays Generate in the demo once a report exists, and never calls it before', () => {
    expect(render(overview({ canGenerate: true, blockedReason: null }), { isDemo: true })).toContain('>Generate report<')
    const none = render(overview({ reports: [], canGenerate: false, blockedReason: null }), { isDemo: true })
    expect(none).toContain('The demo’s report is being prepared.')
    expect(none).not.toContain('Generate report')
    const played = render(overview({ canGenerate: true, blockedReason: null }), { isDemo: true, demoGenerated: true })
    expect(played).toContain('View current report')
    expect(played).not.toContain('Generate report')
  })

  it('shows a generate error', () => {
    expect(render(overview(), { generateError: 'A new report isn’t available yet' })).toContain('A new report isn’t available yet')
  })
})

const row = (entryId: number, overrides: Partial<EntryResult> = {}): EntryResult => ({
  entryId, entryType: 'BUY', ticker: 'NVDA', timestamp: '2026-10-02T14:00:00Z', excerpt: 'Data centre demand', price: 100,
  result: 0.3, change: 0.3, high: 0.42, low: -0.05, asOf: new Date().toISOString(), ...overrides,
})
const horizonStats = (overrides: Partial<HorizonStats> = {}): HorizonStats => ({
  best: [row(1)],
  worst: [row(2, { entryType: 'SELL', ticker: 'AAPL', result: -0.08, change: 0.08, excerpt: 'Taking profit' })],
  swings: [row(1)],
  groups: [
    { kind: 'RUN_UP', count: 5, known: 4, average: 0.062, hitRate: 0.75, baselineKnown: 9, baselineAverage: 0.021 },
    { kind: 'DIP', count: 2, known: 2, average: 0.1, hitRate: 1, baselineKnown: 11, baselineAverage: 0.03 },
    { kind: 'QUICK_EXIT', count: 0, known: 0, average: null, hitRate: null, baselineKnown: 3, baselineAverage: 0.02 },
    { kind: 'NO_REASON', count: 3, known: 3, average: -0.04, hitRate: 0.333, baselineKnown: 8, baselineAverage: 0.05 },
  ],
  scorecard: [
    { kind: 'TYPE', name: 'BUY', color: null, count: 6, average: 0.05, hitRate: 0.5 },
    { kind: 'TAG', name: 'patient', color: '#888888', count: 2, average: -0.01, hitRate: 0.5 },
  ],
  ...overrides,
})
const stats: InsightStats = { priced: 7, sinceEntry: horizonStats(), days30: horizonStats({ best: [], worst: [], swings: [] }) }

describe('your numbers', () => {
  it('ranks entries, flips a sell to the move it missed, and shows the range of a swing', () => {
    const html = text(render(overview(), { stats }))
    expect(html).toContain('Held up best NVDA Buy Oct 2, 2026 Data centre demand +30.0%')
    expect(html).toContain('AAPL Sell Oct 2, 2026 Taking profit −8.0% Missed +8.0%')
    expect(html).toContain('−5.0% to +42.0% Ended +30.0%')
  })

  it('shows a pattern’s average only once enough trades have a result', () => {
    const html = text(render(overview(), { stats }))
    expect(html).toContain('+6.2% 3 of 4 gained Your other buys +2.1%')
    expect(html).toMatch(/Bought after a drop .* Still forming 2 of 3 with a result/)
    expect(html).toMatch(/Quick exits .* None yet/)
    expect(html).toContain('−4.0% 1 of 3 gained Trades with one +5.0%')
  })

  it('puts comparisons before rankings, with no subtitle', () => {
    const html = text(render(overview(), { stats }))
    const at = (s: string) => html.indexOf(s)
    expect(at('Patterns in your trades')).toBeLessThan(at('By type and tag'))
    expect(at('By type and tag')).toBeLessThan(at('Held up best'))
    expect(at('Held up worst')).toBeLessThan(at('Largest swings'))
    expect(html).not.toContain('How the price moved after')
  })

  it('points a pattern to the latest report when it covers the same habit', () => {
    const withRunUp = overview()
    withRunUp.reports[0].behaviors.push({ kind: 'run_up', subject: null, figures: [] })
    expect(text(render(withRunUp, { stats }))).toMatch(/Bought after a run-up .* In your Oct 30 report →/)
    expect(text(render(overview(), { stats }))).not.toContain('In your Oct 30 report')
  })

  it('scores each type and tag', () => {
    const html = text(render(overview(), { stats }))
    expect(html).toContain('Buy 6 +5.0% 50%')
    expect(html).toContain('patient 2 −1.0% 50%')
  })

  it('says why a 30-day view is empty', () => {
    const html = render(overview(), { stats, horizon: 'days30' })
    expect(text(html)).toContain('No entry is 30 days old with a price yet.')
    expect(html).toMatch(/aria-pressed="true"[^>]*>30 days after/)
  })

  it('places the swing’s end and the entry price on one scale', async () => {
    const { swingScale } = await import('../utils/insightStats')
    expect(swingScale({ low: -0.1, high: 0.3, change: 0.1 })).toEqual({ from: 0, to: 100, entry: 25, end: 50 })
    // a range wholly above the entry price still shows the entry at the left edge
    expect(swingScale({ low: 0.1, high: 0.2, change: 0.2 })).toEqual({ from: 50, to: 100, entry: 0, end: 100 })
  })
})

describe('report view', () => {
  it('fills the Insights area with every card in a row, the current one shown, and circular arrows', () => {
    const html = render(overview(), { pane: card(1) })
    expect(html).toMatch(/class="fixed z-30/)
    expect(text(html)).toContain('Friday, Oct 30, 2026 2 of 4')
    expect(html).toContain('translateX(-100%)')
    expect(html.match(/aria-hidden="false"/g)).toHaveLength(1)
    // the other three cards and the closing page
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

  it('shows a calm loading view while generating, with no percent or countdown', () => {
    const html = render(overview({ status: 'GENERATING' }), { pane: { kind: 'generating' } })
    expect(html).toContain('Reading your journal and trades')
    expect(html).toContain('← Back')
    expect(html).toContain('Generating…')
    expect(html).not.toMatch(/\d+%/)
  })

  it('uses no "·" anywhere on the page', () => {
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
    // closed, one line each; open, how many gained and the average per decision
    expect(words).toContain('These 5 decisions +$1,240 +8.4% 4 of 5 gained Total +$1,240 , average return +8.4% Average per decision +$248')
    expect(words).toContain('Your other 6 decisions +$2,210 +12.1% 4 of 5 gained, 1 not known yet')
    expect(html.match(/<details class="group\/row">/g)).toHaveLength(2)
    expect(words).toContain('Since your report on Oct 27: 1 new decision')
    expect(html).toContain('It keeps going up, I don’t want to be left behind')
    // a deleted entry's words aren't shown again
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
