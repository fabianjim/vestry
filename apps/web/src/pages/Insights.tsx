import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import BehaviorPane from '../components/insights/BehaviorPane'
import { BackedBehaviorsSection, EntryPatternsSection, MorningUpdateCallout } from '../components/insights/InsightsSections'
import ReportArchive from '../components/insights/ReportArchive'
import JournalDetailPanel from '../components/JournalDetailPanel'
import { useInsights } from '../hooks/useInsights'
import { insightsApi } from '../services/api'
import { journalQueries } from '../services/queries'
import type { BehaviorReport, InsightStats, InsightsOverview, ReportSummary, StatsHorizon } from '../types/insights'
import type { JournalEntry } from '../types/journal'
import { marketDay } from '../utils/dateUtils'
import { ARCHIVE_STEP, distinctReports, loadDistinctReports } from '../utils/insights'

export type Pane = { kind: 'generating' } | { kind: 'report'; day: string; index: number } | null

type ViewProps = {
  overview: InsightsOverview | undefined
  activeReport: BehaviorReport | undefined
  stats: InsightStats | undefined
  statsLoading: boolean
  statsError: boolean
  horizon: StatsHorizon
  // hindsight isn't configured
  aiOff: boolean
  unreachable: boolean
  loading: boolean
  pane: Pane
  // the earlier reports, in place of the page
  archive: boolean
  reports: ReportSummary[]
  visibleReports: number
  hasOlder: boolean
  loadingOlder: boolean
  olderError: boolean
  entries: JournalEntry[] | undefined
  todayDay?: string
  dismissedDay?: string | null
  onHorizon: (horizon: StatsHorizon) => void
  onOpen: (day: string, index: number) => void
  onPaneIndex: (index: number) => void
  onClosePane: () => void
  onArchive: (open: boolean) => void
  onShowOlder: () => void
  onOpenEntry: (entryId: number) => void
}

/**
 * Insights across the user's journal: active backed behaviors from Hindsight (with a morning callout only when
 * new behaviors or new backing decisions were found), paired with deterministic performance across entry types,
 * tags, and associated behaviors.
 */
export function InsightsView(props: ViewProps) {
  const archived = distinctReports(props.reports)
  const latestDay = props.reports[0]?.day ?? null
  const todayDay = props.todayDay ?? marketDay(Date.now())

  return (
    <div className="mx-auto max-w-6xl">
      {props.archive ? (
        <ReportArchive
          reports={archived}
          visible={props.visibleReports}
          hasOlder={props.hasOlder}
          loadingOlder={props.loadingOlder}
          olderError={props.olderError}
          onShowOlder={props.onShowOlder}
          onOpen={props.onOpen}
          onBack={() => props.onArchive(false)}
        />
      ) : (
        <div>
          <header className="mb-6">
            <h1 className="text-2xl font-90 tracking-tight">Insights</h1>
          </header>

          {!props.aiOff && !props.unreachable && !props.loading && (
            <MorningUpdateCallout
              reports={props.reports}
              todayDay={todayDay}
              dismissedDay={props.dismissedDay ?? null}
              onReview={props.onOpen}
            />
          )}

          <BackedBehaviorsSection
            overview={props.overview}
            reports={props.reports}
            activeReport={props.activeReport}
            aiOff={props.aiOff}
            unreachable={props.unreachable}
            loading={props.loading}
            hasEarlier={props.hasOlder || archived.length > 1}
            onOpen={props.onOpen}
            onEarlier={() => props.onArchive(true)}
          />

          <EntryPatternsSection
            stats={props.stats}
            statsLoading={props.statsLoading}
            statsError={props.statsError}
            horizon={props.horizon}
            onHorizon={props.onHorizon}
            activeReport={props.aiOff ? undefined : props.activeReport}
            onOpenReportCard={latestDay ? index => props.onOpen(latestDay, index) : null}
            onOpenEntry={props.onOpenEntry}
          />
        </div>
      )}

      {props.pane && (
        <BehaviorPane
          mode={props.pane}
          entries={props.entries}
          onIndex={props.onPaneIndex}
          onClose={props.onClosePane}
          onOpenEntry={props.onOpenEntry}
        />
      )}
    </div>
  )
}

export default function Insights() {
  useEffect(() => {
    document.title = 'Insights'
  }, [])

  const client = useQueryClient()
  const { stats, availability, available, overview, latestReport } = useInsights()
  const [horizon, setHorizon] = useState<StatsHorizon>('SINCE_ENTRY')
  const [pane, setPane] = useState<Pane>(null)
  const [dismissedDay, setDismissedDay] = useState<string | null>(null)
  const [selected, setSelected] = useState<JournalEntry | null>(null)
  const [archive, setArchive] = useState(false)
  const [older, setOlder] = useState<{ reports: ReportSummary[]; hasOlder: boolean } | null>(null)
  const [visibleReports, setVisibleReports] = useState(ARCHIVE_STEP)
  const returnFocus = useRef<HTMLElement | null>(null)
  const entries = useQuery({ ...journalQueries.entries(), enabled: pane?.kind === 'report' })
  const loadOlder = useMutation({
    mutationFn: (count: number) => loadDistinctReports(rawReports, hasOlder, count, async before => {
      const page = await insightsApi.olderReports(before)
      if (page.unavailable) throw new Error('unavailable')
      return page
    }),
    onSuccess: (result, count) => {
      setOlder(result)
      setVisibleReports(count)
    },
  })

  const data = overview.data
  const recent = data?.reports ?? []
  // the overview wins where the two overlap, so a report arriving after older ones were loaded leaves no gap
  const rawReports = [...recent, ...(older?.reports ?? []).filter(r => r.day < (recent[recent.length - 1]?.day ?? ''))]
  const hasOlder = older ? older.hasOlder : !!data?.hasOlder
  // the current step isn't filled yet: the archive just opened, or its first load failed
  const underfilled = hasOlder && distinctReports(rawReports).length <= visibleReports

  const openArchive = (open: boolean) => {
    setArchive(open)
    if (open && underfilled && !loadOlder.isPending) loadOlder.mutate(visibleReports)
  }

  const rememberTrigger = () => {
    if (!pane && document.activeElement instanceof HTMLElement) returnFocus.current = document.activeElement
  }
  const openReport = (day: string, index: number) => {
    rememberTrigger()
    setDismissedDay(day)
    setPane({ kind: 'report', day, index })
  }
  const closePane = () => {
    setPane(null)
    returnFocus.current?.focus()
    returnFocus.current = null
  }
  const openEntry = async (entryId: number) => {
    try {
      setSelected(await client.fetchQuery(journalQueries.entry(entryId)))
    } catch {
      // deleted since the report or scorecard loaded; the next load marks it
    }
  }

  return (
    <div className="mt-6 mb-8 px-3 md:pr-8">
      <InsightsView
        overview={data}
        activeReport={latestReport.data}
        stats={stats.data}
        statsLoading={stats.isPending}
        statsError={stats.isError}
        horizon={horizon}
        aiOff={availability.data?.available === false}
        unreachable={availability.isError || overview.isError}
        loading={availability.isPending || (available && overview.isPending)}
        pane={pane}
        archive={archive}
        reports={rawReports}
        visibleReports={visibleReports}
        hasOlder={hasOlder}
        loadingOlder={loadOlder.isPending}
        olderError={loadOlder.isError}
        entries={entries.data}
        dismissedDay={dismissedDay}
        onHorizon={setHorizon}
        onOpen={openReport}
        onPaneIndex={index => setPane(current => (current?.kind === 'report' ? { ...current, index } : current))}
        onClosePane={closePane}
        onArchive={openArchive}
        onShowOlder={() => loadOlder.mutate(underfilled ? visibleReports : visibleReports + ARCHIVE_STEP)}
        onOpenEntry={openEntry}
      />
      {selected && (
        <JournalDetailPanel
          key={selected.id}
          entry={selected}
          onEntryCreated={setSelected}
          onClose={() => setSelected(null)}
          onEntryClick={setSelected}
        />
      )}
    </div>
  )
}
