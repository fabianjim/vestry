import type { ReactNode } from 'react'
import { JOURNAL_STYLES } from '../../constants/journalStyles'
import type { EntryResult, InsightStats as Stats, ReportSummary, ScoreRow, StatsGroup, StatsHorizon } from '../../types/insights'
import { reportDayShort, shownBehaviors } from '../../utils/insights'
import { entryDate, gained, GROUPS, groupState, MIN_GROUP, percent, resultNote, staleUntil, swingScale, tone } from '../../utils/insightStats'
import SegmentedControl from '../SegmentedControl'

const HORIZONS = [
  { value: 'days30', label: '30 days after' },
  { value: 'sinceEntry', label: 'Since entry' },
] as const

// a pattern and the report behavior about the same habit, so a row can point to it
const SAME_HABIT: Partial<Record<StatsGroup['kind'], string>> = { RUN_UP: 'run_up', NO_REASON: 'undocumented', QUICK_EXIT: 'overtrading' }

type Props = {
  stats: Stats | undefined
  error: boolean
  horizon: StatsHorizon
  onHorizon: (horizon: StatsHorizon) => void
  onOpenEntry: (entryId: number) => void
  // the latest report, when there is one, and how to open it at a behavior
  latest?: ReportSummary
  onOpenReport?: (day: string, index: number) => void
  now?: number
}

/**
 * Insights counted from the user's entries, trades and stored prices, next to hindsight's reports. Comparisons with
 * the user's own baseline come first, rankings by outcome after.
 */
export default function InsightStats({ stats, error, horizon, onHorizon, onOpenEntry, latest, onOpenReport, now }: Props) {
  const view = stats?.[horizon]
  const waiting = horizon === 'days30' ? 'No entry is 30 days old with a price yet.' : 'No entry has a later price yet.'
  const inReport = latest ? shownBehaviors(latest.behaviors).map(b => b.kind) : []
  const reportIndex = (group: StatsGroup) => {
    const kind = SAME_HABIT[group.kind]
    return kind ? inReport.indexOf(kind) : -1
  }

  return (
    <section aria-labelledby="your-numbers-title">
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
        <h2 id="your-numbers-title" className="text-lg font-130">Your numbers</h2>
        <SegmentedControl label="Measure results" options={HORIZONS} value={horizon} onChange={onHorizon} />
      </div>

      {error ? (
        <p role="alert" className="mt-4 text-sm text-muted">Your numbers can’t be loaded right now.</p>
      ) : !stats || !view ? (
        <p role="status" className="mt-4 text-sm text-muted">Loading…</p>
      ) : stats.priced === 0 ? (
        <p className="mt-4 text-sm text-muted">Results appear once you’ve written entries about a ticker and its price has moved.</p>
      ) : (
        <div className="mt-6 grid gap-x-16 gap-y-12 lg:grid-cols-2">
          <Block title="Patterns in your trades" note={`Averages show once ${MIN_GROUP} trades have a result.`}>
            <ul className="divide-y divide-border-subtle">
              {view.groups.map(group => {
                const index = reportIndex(group)
                return (
                  <GroupRow key={group.kind} group={group} report={latest && onOpenReport && index >= 0
                    ? { day: latest.day, open: () => onOpenReport(latest.day, index) } : undefined} />
                )
              })}
            </ul>
          </Block>
          <Block title="By type and tag" empty={view.scorecard.length === 0 && waiting}>
            <Scorecard rows={view.scorecard} />
          </Block>
          <Block title="Held up best" empty={view.best.length === 0 && waiting}>
            <EntryList rows={view.best} onOpenEntry={onOpenEntry} now={horizon === 'sinceEntry' ? now : undefined} />
          </Block>
          <Block title="Held up worst" empty={view.worst.length === 0 && (view.best.length ? 'Nothing has gone against you here.' : waiting)}>
            <EntryList rows={view.worst} onOpenEntry={onOpenEntry} now={horizon === 'sinceEntry' ? now : undefined} />
          </Block>
          <Block title="Largest swings" note="From the lowest to the highest price after the entry." empty={view.swings.length === 0 && waiting} wide>
            <SwingList rows={view.swings} onOpenEntry={onOpenEntry} />
          </Block>
        </div>
      )}
    </section>
  )
}

function Block({ title, note, empty, wide, children }: {
  title: string; note?: string; empty?: string | false; wide?: boolean; children: ReactNode
}) {
  return (
    <section aria-label={title} className={`min-w-0 ${wide ? 'lg:col-span-2' : ''}`}>
      <h3 className="text-sm font-130">{title}</h3>
      {note && <p className="text-xs text-muted mt-0.5">{note}</p>}
      <div className="mt-2 border-t border-border">
        {empty ? <p className="py-3 text-sm text-muted">{empty}</p> : children}
      </div>
    </section>
  )
}

const ROW = 'flex w-full items-start justify-between gap-4 rounded-md px-2 py-2.5 -mx-2 text-left text-sm hover:bg-surface-hover transition-colors pointer-coarse:min-h-[44px]'

function EntryHead({ row }: { row: EntryResult }) {
  return (
    <span className="flex items-baseline gap-2">
      <span className="font-130">{row.ticker}</span>
      <span className="text-xs text-muted">{JOURNAL_STYLES[row.entryType].label}</span>
      <span className="text-xs text-muted tabular-nums">{entryDate(row.timestamp)}</span>
    </span>
  )
}

function EntryList({ rows, onOpenEntry, now }: { rows: EntryResult[]; onOpenEntry: (id: number) => void; now?: number }) {
  return (
    <ul className="divide-y divide-border-subtle">
      {rows.map(row => {
        const note = resultNote(row)
        const stale = now !== undefined ? staleUntil(row.asOf, now) : null
        return (
          <li key={row.entryId}>
            <button type="button" onClick={() => onOpenEntry(row.entryId)} className={ROW}>
              <span className="min-w-0">
                <EntryHead row={row} />
                {row.excerpt && <span className="mt-0.5 block truncate text-muted">{row.excerpt}</span>}
              </span>
              <span className="shrink-0 text-right tabular-nums">
                <span className={`block ${tone(row.result)}`}>{percent(row.result)}</span>
                {note && <span className="block text-xs text-muted">{note}</span>}
                {stale && <span className="block text-xs text-muted">to {stale}</span>}
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

function SwingList({ rows, onOpenEntry }: { rows: EntryResult[]; onOpenEntry: (id: number) => void }) {
  return (
    <ul className="divide-y divide-border-subtle">
      {rows.map(row => {
        const scale = swingScale(row)
        return (
          <li key={row.entryId}>
            <button type="button" onClick={() => onOpenEntry(row.entryId)} className={`${ROW} items-center`}>
              <span className="min-w-0 flex-1">
                <EntryHead row={row} />
                {/* the range after the entry, the entry's price as a tick and where it ended as a dot */}
                <span aria-hidden="true" className="relative mt-2 block h-1 w-full max-w-64 rounded-full bg-surface-active">
                  <span className="absolute inset-y-0 rounded-full bg-secondary/40"
                    style={{ left: `${scale.from}%`, width: `${Math.max(scale.to - scale.from, 1)}%` }} />
                  <span className="absolute -top-1 h-3 w-px bg-secondary" style={{ left: `${scale.entry}%` }} />
                  <span className="absolute top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground"
                    style={{ left: `${scale.end}%` }} />
                </span>
              </span>
              <span className="shrink-0 text-right tabular-nums">
                <span className="block">{percent(row.low)} to {percent(row.high)}</span>
                <span className="block text-xs text-muted">Ended {percent(row.change)}</span>
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

function GroupRow({ group, report }: { group: StatsGroup; report?: { day: string; open: () => void } }) {
  const copy = GROUPS[group.kind]
  const state = groupState(group)
  return (
    <li className="flex items-start justify-between gap-4 py-2.5 text-sm">
      <span className="min-w-0">
        <span className="block">{copy.title}</span>
        <span className="block text-xs text-muted">{copy.detail}</span>
        {report && (
          <button type="button" onClick={report.open}
            className="mt-1 text-xs text-link hover:text-primary-hover transition-colors pointer-coarse:min-h-[40px]">
            In your {reportDayShort(report.day)} report →
          </button>
        )}
      </span>
      <span className="shrink-0 text-right tabular-nums">
        {state.kind === 'none' ? (
          <span className="text-muted">None yet</span>
        ) : state.kind === 'forming' ? (
          <>
            <span className="block text-muted">Still forming</span>
            <span className="block text-xs text-muted">{state.known} of {MIN_GROUP} with a result</span>
          </>
        ) : (
          <>
            <span className={`block ${tone(state.average)}`}>{percent(state.average)}</span>
            <span className="block text-xs text-muted">{gained(state.hitRate, state.known)}</span>
            {group.baselineAverage != null && group.baselineKnown > 0 && (
              <span className="block text-xs text-muted">{copy.baseline} {percent(group.baselineAverage)}</span>
            )}
          </>
        )}
      </span>
    </li>
  )
}

function Scorecard({ rows }: { rows: ScoreRow[] }) {
  return (
    <table className="w-full text-sm tabular-nums">
      <thead>
        <tr className="text-xs text-muted">
          <th scope="col" className="py-2 text-left font-90">Type or tag</th>
          <th scope="col" className="py-2 text-right font-90">With a result</th>
          <th scope="col" className="py-2 text-right font-90">Average</th>
          <th scope="col" className="py-2 text-right font-90">Gained</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-border-subtle">
        {rows.map(row => (
          <tr key={`${row.kind}-${row.name}`}>
            <th scope="row" className="py-2 text-left font-90">
              {row.kind === 'TYPE' ? (JOURNAL_STYLES[row.name as keyof typeof JOURNAL_STYLES]?.label ?? row.name) : (
                <span className="inline-flex items-center gap-2">
                  <span aria-hidden="true" className="size-2 rounded-full" style={{ backgroundColor: row.color ?? undefined }} />
                  {row.name}
                </span>
              )}
            </th>
            <td className="py-2 text-right text-secondary">{row.count}</td>
            <td className={`py-2 text-right ${tone(row.average)}`}>{percent(row.average)}</td>
            <td className="py-2 text-right text-secondary">{Math.round(row.hitRate * 100)}%</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
