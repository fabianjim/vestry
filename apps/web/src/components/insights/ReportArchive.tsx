import { useState } from 'react'
import type { ReportSummary } from '../../types/insights'
import { behaviorKey, behaviorName, behaviorTitle, newBehaviors, reportDayLong, shownBehaviors } from '../../utils/insights'
import { ChevronLeftIcon } from '../icons'

type Props = {
  reports: ReportSummary[]
  // how many of the loaded reports to list
  visible: number
  hasOlder: boolean
  loadingOlder: boolean
  olderError: boolean
  onShowOlder: () => void
  onOpen: (day: string, index: number) => void
  onBack: () => void
}

const QUIET = 'text-sm text-link hover:text-primary-hover transition-colors pointer-coarse:min-h-[40px] disabled:text-muted disabled:cursor-default'

/** The newest `visible` reports by date, searchable by the behaviors in it; a report opens at the first one that matches. */
export default function ReportArchive({ reports, visible, hasOlder, loadingOlder, olderError, onShowOlder, onOpen, onBack }: Props) {
  const [query, setQuery] = useState('')
  const [names, setNames] = useState<string[]>([])
  const listed = reports.slice(0, visible)
  const present = [...new Set(listed.flatMap(r => shownBehaviors(r.behaviors).map(behaviorName)))]
  const q = query.trim().toLowerCase()
  const filtering = q.length > 0 || names.length > 0
  const matches = (b: ReportSummary['behaviors'][number]) => (!names.length || names.includes(behaviorName(b)))
    && (!q || behaviorName(b).toLowerCase().includes(q) || behaviorTitle(b).toLowerCase().includes(q))
  const shown = listed.filter(r => !filtering || shownBehaviors(r.behaviors).some(matches))
  const toggle = (name: string) => setNames(list => (list.includes(name) ? list.filter(n => n !== name) : [...list, name]))

  return (
    <div className="mx-auto max-w-3xl">
      <button type="button" onClick={onBack}
        className="-ml-1 inline-flex items-center gap-1 text-sm text-secondary hover:text-foreground transition-colors pointer-coarse:min-h-[40px]">
        <ChevronLeftIcon className="size-4" /> Insights
      </button>
      <h1 className="mt-3 text-2xl font-90 tracking-tight">Reports</h1>

      <div className="mt-6 space-y-3">
        <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search behaviors…" aria-label="Search behaviors"
          className="w-full rounded-md border border-border-control bg-background px-2 py-2 text-sm text-foreground placeholder-muted focus:outline-none focus:ring-2 focus:ring-primary" />
        {present.length > 0 && (
          <div className="flex items-start gap-4">
            <div className="flex flex-1 flex-wrap gap-2">
              {present.map(name => (
                <button key={name} type="button" onClick={() => toggle(name)} aria-pressed={names.includes(name)}
                  className={`rounded-full border px-2.5 py-1 text-xs transition-colors pointer-coarse:min-h-[40px] ${names.includes(name)
                    ? 'border-primary-border bg-primary-soft text-foreground' : 'border-border bg-surface-hover text-secondary hover:text-foreground'}`}>
                  {name}
                </button>
              ))}
            </div>
            <button type="button" onClick={() => { setQuery(''); setNames([]) }}
              className={`shrink-0 py-0.5 text-sm text-secondary underline hover:text-foreground pointer-coarse:min-h-[40px] ${filtering ? '' : 'invisible'}`}>
              Clear
            </button>
          </div>
        )}
      </div>

      {shown.length > 0 ? (
        <ul className="mt-6 divide-y divide-border-subtle border-y border-border">
          {shown.map(report => {
            const behaviors = shownBehaviors(report.behaviors)
            const index = reports.indexOf(report)
            // the oldest loaded report has nothing loaded to compare with, so marks none
            const older = reports[index + 1]
            const fresh = new Set(older ? newBehaviors(report, older).map(behaviorKey) : [])
            const first = filtering ? Math.max(0, behaviors.findIndex(matches)) : 0
            return (
              <li key={report.day}>
                <button type="button" onClick={() => onOpen(report.day, first)}
                  className="-mx-2 box-content flex w-full items-start justify-between gap-6 rounded-md px-2 py-3 text-left hover:bg-surface-hover transition-colors">
                  <span className="min-w-0">
                    <span className="block text-sm tabular-nums">{reportDayLong(report.day)}</span>
                    <span className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
                      {behaviors.map(b => (
                        <span key={behaviorKey(b)} className={filtering && matches(b) ? 'text-foreground' : 'text-muted'}>
                          {behaviorName(b)}{fresh.has(behaviorKey(b)) && <span className="ml-1 text-primary">new</span>}
                        </span>
                      ))}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs text-muted tabular-nums">
                    {behaviors.length === 1 ? '1 behavior' : `${behaviors.length} behaviors`}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="mt-6 text-sm text-muted">{filtering ? 'No listed report has that behavior.' : 'No reports yet.'}</p>
      )}

      {(hasOlder || reports.length > visible) && (
        <button type="button" onClick={onShowOlder} disabled={loadingOlder} className={`${QUIET} mt-3`}>
          {loadingOlder ? 'Loading…' : 'Show more'}
        </button>
      )}
      {olderError && <p role="alert" className="mt-2 text-sm text-error">Older reports can’t be loaded right now.</p>}
    </div>
  )
}
