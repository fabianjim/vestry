import type { ReportSummary } from '../../types/insights'
import { behaviorName, behaviorTitle, consequence, reportDayLong, shownBehaviors, signedMoney } from '../../utils/insights'
import { ChevronRightIcon } from '../icons'

type Props = {
  reports: ReportSummary[]
  hasOlder: boolean
  loadingOlder: boolean
  olderError: boolean
  onShowOlder: () => void
  onOpen: (day: string, index: number) => void
}

const QUIET = 'text-sm text-link hover:text-primary-hover transition-colors pointer-coarse:min-h-[40px] disabled:text-muted disabled:cursor-default'
const ROW = '-mx-2 box-content flex w-full rounded-md px-2 text-left hover:bg-surface-hover transition-colors'
const tone = (value: number) => (value < 0 ? 'text-loss' : value > 0 ? 'text-gain' : 'text-secondary')

/** The latest report's behaviors on the page, each opening the pane at its card; earlier reports stay folded below. */
export default function LatestReport({ reports, hasOlder, loadingOlder, olderError, onShowOlder, onOpen }: Props) {
  const [latest, ...earlier] = reports
  if (!latest) return <p className="text-sm text-muted">No reports yet.</p>

  return (
    <section id="reports" aria-labelledby="latest-report-title">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="latest-report-title" className="text-sm font-130">Latest report</h2>
        <span className="text-sm text-muted tabular-nums">{reportDayLong(latest.day)}</span>
      </div>
      <ul className="mt-2 divide-y divide-border-subtle border-y border-border">
        {shownBehaviors(latest.behaviors).map((behavior, index) => {
          const known = consequence(behavior).group?.known
          return (
            <li key={`${behavior.kind}-${behavior.subject}`}>
              <button type="button" onClick={() => onOpen(latest.day, index)}
                className={`group/row ${ROW} items-center justify-between gap-4 py-3 pointer-coarse:min-h-[44px]`}>
                <span className="min-w-0">
                  <span className="block leading-snug">{behaviorTitle(behavior)}</span>
                  <span className="block text-xs text-muted">{behaviorName(behavior)}</span>
                </span>
                <span className="flex shrink-0 items-center gap-4 tabular-nums">
                  {known ? (
                    <span className="text-right">
                      <span className={`block text-sm font-130 ${tone(known.pnl)}`}>{signedMoney(known.pnl)}</span>
                      <span className="block text-xs text-muted">{known.detail}</span>
                    </span>
                  ) : <span className="text-sm text-muted">Not known yet</span>}
                  <ChevronRightIcon className="size-4 text-muted transition-colors group-hover/row:text-foreground" />
                </span>
              </button>
            </li>
          )
        })}
      </ul>

      {(earlier.length > 0 || hasOlder) && (
        <details className="group mt-3">
          <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 text-sm text-secondary hover:text-foreground transition-colors [&::-webkit-details-marker]:hidden pointer-coarse:min-h-[40px]">
            <ChevronRightIcon className="size-3.5 transition-transform group-open:rotate-90 motion-reduce:transition-none" />
            Earlier reports
          </summary>
          <ul className="mt-1 max-w-md">
            {earlier.map(report => {
              const count = shownBehaviors(report.behaviors).length
              return (
                <li key={report.day}>
                  <button type="button" onClick={() => onOpen(report.day, 0)}
                    className={`${ROW} items-baseline justify-between gap-4 py-1.5 text-sm pointer-coarse:min-h-[40px]`}>
                    <span>{reportDayLong(report.day)}</span>
                    <span className="text-xs text-muted">{count === 1 ? '1 behavior' : `${count} behaviors`}</span>
                  </button>
                </li>
              )
            })}
          </ul>
          {hasOlder && (
            <button type="button" onClick={onShowOlder} disabled={loadingOlder} className={`${QUIET} mt-2`}>
              {loadingOlder ? 'Loading…' : 'Show older reports'}
            </button>
          )}
          {olderError && <p role="alert" className="text-error text-sm mt-2">Older reports can’t be loaded right now.</p>}
        </details>
      )}
    </section>
  )
}
