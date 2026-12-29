import { JOURNAL_STYLES } from '../../constants/journalStyles'
import type {
  Behavior, BehaviorReport, BehaviorSummary, EntryResult, InsightStats, InsightsOverview,
  ReportSummary, StatsGroupMember, StatsHorizon,
} from '../../types/insights'
import { formatCurrency } from '../../utils/formatUtils'
import {
  behaviorKey, behaviorName, behaviorTitle, consequence, morningUpdate, newBehaviors, reportDayLong,
  reportDayShort, shownBehaviors, signedMoney, signedPercent, sinceLast,
} from '../../utils/insights'
import {
  associatedBehaviors, entryBehaviorsMap, resolveScorecard,
  type AssociatedBehaviorRow, type LinkedEntryItem, type ResolvedScoreRow,
} from '../../utils/insightStats'
import { ChevronRightIcon } from '../icons'

const tone = (value: number) => (value < 0 ? 'text-loss' : value > 0 ? 'text-gain' : 'text-secondary')
const QUIET = 'text-sm text-link hover:text-primary-hover transition-colors pointer-coarse:min-h-[40px]'
const entryDay = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' })
const formatIsoDay = (iso: string) => entryDay.format(new Date(iso))

export function MorningUpdateCallout({
  reports,
  todayDay,
  dismissedDay,
  onReview,
}: {
  reports: ReportSummary[]
  todayDay: string
  dismissedDay: string | null
  onReview: (day: string, index: number) => void
}) {
  const update = morningUpdate(reports, todayDay)
  if (!update || dismissedDay === update.day) return null

  return (
    <section aria-label="Morning report update"
      className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-lg border border-primary-border bg-primary-soft/40 px-4 py-3">
      <div className="min-w-0">
        <p className="text-xs text-secondary tabular-nums">{reportDayLong(update.day)}</p>
        <p className="mt-0.5 text-sm text-foreground">
          Morning check complete: <span className="font-130">{update.summary}</span>
        </p>
      </div>
      <button type="button" onClick={() => onReview(update.day, update.firstIndex)}
        className="shrink-0 rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground hover:bg-primary-hover active:bg-primary-active transition-colors pointer-coarse:min-h-[40px]">
        Review report
      </button>
    </section>
  )
}

export function BackedBehaviorsSection({
  overview,
  reports,
  activeReport,
  aiOff,
  unreachable,
  loading,
  hasOlder,
  onOpen,
  onEarlier,
}: {
  overview: InsightsOverview | undefined
  reports: ReportSummary[]
  activeReport: BehaviorReport | undefined
  aiOff: boolean
  unreachable: boolean
  loading: boolean
  hasOlder: boolean
  onOpen: (day: string, index: number) => void
  onEarlier: () => void
}) {
  if (aiOff) return null

  const [latest, previous] = reports
  const unavailable = unreachable || overview?.unavailable === true
  const freshKeys = new Set(latest ? newBehaviors(latest, previous).map(behaviorKey) : [])
  const hydrated = activeReport && latest && activeReport.day === latest.day
    ? shownBehaviors(activeReport.behaviors)
    : null
  const summaries: (Behavior | BehaviorSummary)[] = hydrated ?? (latest ? shownBehaviors(latest.behaviors) : [])

  return (
    <section aria-labelledby="backed-behaviors-heading" className="mb-8">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 id="backed-behaviors-heading" className="text-lg font-130">Backed behaviors</h2>
          {latest && !unavailable && (
            <span className="text-xs text-muted tabular-nums">Updated {reportDayShort(latest.day)}</span>
          )}
        </div>
        {!unavailable && (latest || reports.length > 1 || hasOlder) && (
          <div className="flex flex-wrap items-center gap-4">
            {latest && summaries.length > 0 && (
              <button type="button" onClick={() => onOpen(latest.day, 0)} className={QUIET}>
                Open full report
              </button>
            )}
            {(reports.length > 1 || hasOlder) && (
              <button type="button" onClick={onEarlier} className={QUIET}>
                Earlier reports
              </button>
            )}
          </div>
        )}
      </div>

      {loading ? (
        <div className="rounded-lg border border-border bg-surface p-4 text-sm text-muted" role="status">
          Loading behaviors…
        </div>
      ) : unavailable ? (
        <div className="rounded-lg border border-border bg-surface p-4 text-sm text-muted" role="status">
          Behavior reports can’t be reached right now. Your entry patterns below remain available.
        </div>
      ) : summaries.length > 0 && latest ? (
        <div className="rounded-lg border border-border bg-surface">
          <ul className="divide-y divide-border-subtle">
            {summaries.map((item, index) => {
              const { group, baseline } = consequence(item)
              const isFull = 'observation' in item
              const observation = isFull ? item.observation.trim() : ''
              const since = isFull ? sinceLast(item) : null
              const isFresh = previous !== undefined && freshKeys.has(behaviorKey(item))

              return (
                <li key={behaviorKey(item)}>
                  <button type="button" onClick={() => onOpen(latest.day, index)}
                    className="group flex w-full flex-col justify-between gap-3 p-4 text-left hover:bg-surface-hover transition-colors sm:flex-row sm:items-start sm:gap-6 pointer-coarse:min-h-[48px]">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                        <span className="text-base font-130 text-foreground">{behaviorTitle(item)}</span>
                        <span className="text-xs text-muted">{behaviorName(item)}</span>
                        {isFresh && <span className="text-xs text-primary">New</span>}
                      </div>
                      {observation && (
                        <p className="mt-1.5 text-sm text-secondary line-clamp-2">{observation}</p>
                      )}
                      {since && <p className="mt-1 text-xs text-muted">{since}</p>}
                    </div>

                    <div className="flex shrink-0 items-center justify-between gap-3 sm:flex-col sm:items-end sm:justify-start sm:text-right tabular-nums">
                      {group?.known ? (
                        <div>
                          <div className="flex items-baseline gap-2.5 sm:justify-end">
                            <span className={`text-sm font-130 ${tone(group.known.pnl)}`}>
                              {signedMoney(group.known.pnl)}
                            </span>
                            <span className={`text-sm ${tone(group.known.avgReturn)}`}>
                              {signedPercent(group.known.avgReturn)}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-muted">{group.known.detail}</p>
                          {baseline?.known && (
                            <p className="mt-0.5 text-xs text-muted">
                              Against <span className={tone(baseline.known.avgReturn)}>{signedPercent(baseline.known.avgReturn)}</span> baseline
                            </p>
                          )}
                        </div>
                      ) : (
                        <div className="text-xs text-muted">
                          {group ? `${group.label}: outcome pending` : 'View evidence'}
                        </div>
                      )}
                      <ChevronRightIcon className="size-4 shrink-0 text-muted transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none sm:hidden" />
                    </div>
                  </button>
                </li>
              )
            })}
          </ul>

        </div>
      ) : (
        <div className="rounded-lg border border-border bg-surface p-4 text-sm text-muted">
          <p className="text-secondary">
            No recurring behavior stands out yet. Reports update automatically the morning after new activity once a pattern has at least 3 decisions behind it.
          </p>
        </div>
      )}
    </section>
  )
}

export function EntryPatternsSection({
  stats,
  statsLoading,
  statsError,
  horizon,
  onHorizon,
  activeReport,
  onOpenReportCard,
  onOpenEntry,
}: {
  stats: InsightStats | undefined
  statsLoading: boolean
  statsError: boolean
  horizon: StatsHorizon
  onHorizon: (next: StatsHorizon) => void
  activeReport: BehaviorReport | undefined
  onOpenReportCard: ((index: number) => void) | null
  onOpenEntry: (entryId: number) => void
}) {
  const current = stats ? (horizon === 'SINCE_ENTRY' ? stats.sinceEntry : stats.days30) : undefined
  const { byType, byTag } = current ? resolveScorecard(current) : { byType: [], byTag: [] }
  const behaviorsByEntry = entryBehaviorsMap(activeReport)
  const associated = associatedBehaviors(activeReport, current)

  return (
    <section aria-label="Entry performance" className="space-y-6">
      <div className="flex justify-end">
        <div role="group" aria-label="Performance window"
          className="inline-flex rounded-md border border-border bg-surface p-0.5 text-xs">
          {([
            ['SINCE_ENTRY', 'Since entry'],
            ['DAYS_30', '30 days after'],
          ] as const).map(([value, label]) => (
            <button key={value} type="button" aria-pressed={horizon === value}
              onClick={() => onHorizon(value)}
              className={`rounded px-3 py-1.5 transition-colors pointer-coarse:min-h-[36px] ${
                horizon === value
                  ? 'bg-surface-active text-foreground font-130'
                  : 'text-secondary hover:text-foreground'
              }`}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {statsLoading ? (
        <div className="rounded-lg border border-border bg-surface p-4 text-sm text-muted" role="status">
          Loading entry patterns…
        </div>
      ) : statsError ? (
        <div className="rounded-lg border border-border bg-surface p-4 text-sm text-error" role="alert">
          Entry statistics can’t be loaded right now.
        </div>
      ) : (
        <>
          <div className="grid gap-6 lg:grid-cols-2">
            <ScorePanel
              title="Performance by entry type"
              emptyText={horizon === 'DAYS_30'
                ? 'No priced entries have 30 days of price history yet.'
                : 'Write an entry with a ticker during market tracking to see how each entry type holds up.'}
              rows={byType}
              behaviorsByEntry={behaviorsByEntry}
              onOpenEntry={onOpenEntry}
            />
            <ScorePanel
              title="Performance by tag"
              emptyText={horizon === 'DAYS_30'
                ? 'No tagged entries have 30 days of price history yet.'
                : 'Add tags like #earnings or #thesis to ticker entries to compare performance across themes.'}
              rows={byTag}
              behaviorsByEntry={behaviorsByEntry}
              onOpenEntry={onOpenEntry}
            />
          </div>

          <AssociatedBehaviorsPanel
            rows={associated}
            onOpenReportCard={onOpenReportCard}
            onOpenEntry={onOpenEntry}
          />
        </>
      )}
    </section>
  )
}

function ScorePanel({
  title,
  emptyText,
  rows,
  behaviorsByEntry,
  onOpenEntry,
}: {
  title: string
  emptyText: string
  rows: ResolvedScoreRow[]
  behaviorsByEntry: Map<number, string[]>
  onOpenEntry: (entryId: number) => void
}) {
  return (
    <div className="rounded-lg border border-border bg-surface p-4">
      <h3 className="text-sm font-130 text-foreground">{title}</h3>
      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-muted">{emptyText}</p>
      ) : (
        <div className="mt-3 divide-y divide-border-subtle border-t border-border-subtle">
          {rows.map(row => (
            <details key={row.key} className="group/row">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-2.5 text-sm [&::-webkit-details-marker]:hidden pointer-coarse:min-h-[40px]">
                <span className="flex min-w-0 items-center gap-2">
                  <ChevronRightIcon className="size-3.5 shrink-0 text-muted transition-transform group-open/row:rotate-90 motion-reduce:transition-none" />
                  {row.color && (
                    <span aria-hidden="true" className="size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: row.color }} />
                  )}
                  <span className="truncate text-foreground">
                    {row.kind === 'TAG' ? `#${row.label}` : row.label}
                  </span>
                </span>
                <span className="flex shrink-0 items-baseline gap-3 tabular-nums">
                  <span className="text-xs text-muted">{row.hitText}</span>
                  <span className={`font-130 ${tone(row.average)}`}>{signedPercent(row.average)}</span>
                </span>
              </summary>

              {row.entries.length > 0 && (
                <ul className="space-y-2 pb-3 pl-[22px]">
                  {row.entries.map(entry => (
                    <PricedEntryItem
                      key={entry.entryId}
                      entry={entry}
                      associatedNames={behaviorsByEntry.get(entry.entryId) ?? []}
                      onOpenEntry={onOpenEntry}
                    />
                  ))}
                </ul>
              )}
            </details>
          ))}
        </div>
      )}
    </div>
  )
}

function PricedEntryItem({
  entry,
  associatedNames,
  onOpenEntry,
}: {
  entry: EntryResult
  associatedNames: string[]
  onOpenEntry: (entryId: number) => void
}) {
  return (
    <li className="text-xs">
      <button type="button" onClick={() => onOpenEntry(entry.entryId)}
        className="flex w-full items-start justify-between gap-3 rounded px-1.5 py-1.5 text-left hover:bg-surface-hover transition-colors pointer-coarse:min-h-[40px]">
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="font-130 text-foreground">{entry.ticker}</span>
            <span className="text-muted">{JOURNAL_STYLES[entry.entryType].label}</span>
            <span className="text-muted tabular-nums">{formatIsoDay(entry.timestamp)}</span>
          </span>
          {associatedNames.length > 0 && (
            <span className="mt-0.5 block text-muted">
              Behaviors: {associatedNames.join(', ')}
            </span>
          )}
        </span>
        <span className={`shrink-0 font-130 tabular-nums ${tone(entry.result)}`}>{signedPercent(entry.result)}</span>
      </button>
    </li>
  )
}

function AssociatedBehaviorsPanel({
  rows,
  onOpenReportCard,
  onOpenEntry,
}: {
  rows: AssociatedBehaviorRow[]
  onOpenReportCard: ((index: number) => void) | null
  onOpenEntry: (entryId: number) => void
}) {
  return (
    <div className="rounded-lg border border-border bg-surface p-4">
      <h3 className="text-sm font-130 text-foreground">Entries by associated behavior</h3>

      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-muted">
          No behaviors in your latest report yet.
        </p>
      ) : (
        <div className="mt-3 divide-y divide-border-subtle border-t border-border-subtle">
          {rows.map(row => (
            <details key={row.key} className="group/row">
              <summary className="flex cursor-pointer list-none flex-col justify-between gap-2 py-3 text-sm sm:flex-row sm:items-center [&::-webkit-details-marker]:hidden pointer-coarse:min-h-[44px]">
                <span className="flex min-w-0 items-baseline gap-2">
                  <ChevronRightIcon className="size-3.5 shrink-0 translate-y-0.5 text-muted transition-transform group-open/row:rotate-90 motion-reduce:transition-none" />
                  <span className="min-w-0">
                    <span className="font-130 text-foreground">{row.title}</span>
                    <span className="ml-2 text-xs text-muted">{row.name}</span>
                  </span>
                </span>

                <span className="flex shrink-0 flex-wrap items-baseline gap-x-3 gap-y-0.5 pl-[22px] sm:justify-end sm:pl-0 tabular-nums">
                  <span className="text-xs text-muted">{row.hitText ?? row.countText}</span>
                  {row.pnl != null && (
                    <span className={`font-130 ${tone(row.pnl)}`}>{signedMoney(row.pnl)}</span>
                  )}
                  {row.avgReturn != null && (
                    <span className={row.pnl == null ? `font-130 ${tone(row.avgReturn)}` : tone(row.avgReturn)}>
                      {signedPercent(row.avgReturn)}
                    </span>
                  )}
                </span>
              </summary>

              <div className="space-y-3 pb-3 pl-[22px] text-xs">
                {row.baselineText && <p className="text-muted">{row.baselineText}</p>}

                {row.entries.length > 0 && (
                  <ul className="space-y-1.5">
                    {row.entries.map(item => (
                      <LinkedEntryRow key={item.entryId} item={item} onOpenEntry={onOpenEntry} />
                    ))}
                  </ul>
                )}

                {row.members.length > 0 && (
                  <ul className="space-y-1.5">
                    {row.members.map(member => (
                      <GroupMemberRow
                        key={member.tradeId}
                        member={member}
                        onOpenEntry={onOpenEntry}
                      />
                    ))}
                  </ul>
                )}

                {row.entries.length === 0 && row.members.length === 0 && (
                  <p className="text-muted">Open the behavior card for the full breakdown.</p>
                )}

                {row.reportIndex != null && onOpenReportCard && (
                  <div>
                    <button type="button" onClick={() => onOpenReportCard(row.reportIndex!)} className={QUIET}>
                      Open behavior card →
                    </button>
                  </div>
                )}
              </div>
            </details>
          ))}
        </div>
      )}

    </div>
  )
}

function LinkedEntryRow({
  item,
  onOpenEntry,
}: {
  item: LinkedEntryItem
  onOpenEntry: (entryId: number) => void
}) {
  return (
    <li>
      <button type="button" onClick={() => onOpenEntry(item.entryId)}
        className="flex w-full items-start justify-between gap-3 rounded px-1.5 py-1.5 text-left hover:bg-surface-hover transition-colors pointer-coarse:min-h-[40px]">
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            {item.ticker && <span className="font-130 text-foreground">{item.ticker}</span>}
            {item.entryType && <span className="text-muted">{JOURNAL_STYLES[item.entryType].label}</span>}
            {item.timestamp && <span className="text-muted tabular-nums">{formatIsoDay(item.timestamp)}</span>}
          </span>
        </span>
        {item.result != null && (
          <span className={`shrink-0 font-130 tabular-nums ${tone(item.result)}`}>{signedPercent(item.result)}</span>
        )}
      </button>
    </li>
  )
}

function GroupMemberRow({
  member,
  onOpenEntry,
}: {
  member: StatsGroupMember
  onOpenEntry: (entryId: number) => void
}) {
  const tradeLine = `${formatIsoDay(member.timestamp)}: ${member.side === 'BUY' ? 'bought' : 'sold'} ${+member.shares.toFixed(4)} ${member.ticker} at ${formatCurrency(member.price)}`
  const content = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block text-secondary tabular-nums">{tradeLine}</span>
      </span>
      {member.result != null && (
        <span className={`shrink-0 font-130 tabular-nums ${tone(member.result)}`}>
          {signedPercent(member.result)}
        </span>
      )}
    </>
  )

  if (member.entryId != null) {
    return (
      <li>
        <button type="button" onClick={() => onOpenEntry(member.entryId!)}
          className="flex w-full items-start justify-between gap-3 rounded px-1.5 py-1 text-left hover:bg-surface-hover transition-colors pointer-coarse:min-h-[36px]">
          {content}
        </button>
      </li>
    )
  }

  return (
    <li className="flex items-start justify-between gap-3 px-1.5 py-1">
      {content}
    </li>
  )
}
