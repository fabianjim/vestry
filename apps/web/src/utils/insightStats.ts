import type { EntryResult, StatsGroup, StatsGroupKind } from '../types/insights'

/** A group needs this many results before its average is shown. */
export const MIN_GROUP = 3
/** A since-entry result whose last price is older than this says when it stops. */
const STALE_MS = 7 * 24 * 60 * 60 * 1000

export const percent = (fraction: number) => `${fraction < 0 ? '−' : '+'}${Math.abs(fraction * 100).toFixed(1)}%`
export const tone = (value: number) => (value < 0 ? 'text-loss' : value > 0 ? 'text-gain' : 'text-secondary')

export const GROUPS: Record<StatsGroupKind, { title: string; detail: string; baseline: string }> = {
  RUN_UP: {
    title: 'Bought after a run-up',
    detail: 'The price had risen 10% or more over the 20 trading days before.',
    baseline: 'Your other buys',
  },
  DIP: {
    title: 'Bought after a drop',
    detail: 'The price had fallen 10% or more over the 20 trading days before.',
    baseline: 'Your other buys',
  },
  QUICK_EXIT: {
    title: 'Quick exits',
    detail: 'Sold out within two weeks of buying. The result is the price’s move after the sale, in its favor.',
    baseline: 'Your longer holds',
  },
  NO_REASON: {
    title: 'No written reason',
    detail: 'Trades with no entry about that ticker on the same day.',
    baseline: 'Trades with one',
  },
}

/** "3 of 5 gained", counted back from the share that gained. */
export const gained = (hitRate: number, count: number) => `${Math.round(hitRate * count)} of ${count} gained`

export type GroupState =
  | { kind: 'none' }
  | { kind: 'forming'; known: number }
  | { kind: 'known'; average: number; hitRate: number; known: number }

export function groupState(group: StatsGroup): GroupState {
  if (group.count === 0) return { kind: 'none' }
  if (group.known < MIN_GROUP || group.average == null || group.hitRate == null) return { kind: 'forming', known: group.known }
  return { kind: 'known', average: group.average, hitRate: group.hitRate, known: group.known }
}

/** A sell's result is the move it stepped out of; anything else's is the move itself. */
export function resultNote(row: Pick<EntryResult, 'entryType' | 'change'>): string | null {
  if (row.entryType !== 'SELL') return null
  return row.change <= 0 ? `Avoided ${percent(row.change)}` : `Missed ${percent(row.change)}`
}

const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' })
export const entryDate = (timestamp: string) => shortDate.format(Date.parse(timestamp))

/** The date prices stop at, when they stopped a while ago (a ticker no one holds is no longer fetched). */
export function staleUntil(asOf: string, now = Date.now()): string | null {
  return now - Date.parse(asOf) > STALE_MS ? entryDate(asOf) : null
}

/**
 * Where the entry's price, the range after it and the end sit on one scale, as percentages of its width.
 * The scale always includes zero, so the entry's own price is on it.
 */
export function swingScale(row: Pick<EntryResult, 'low' | 'high' | 'change'>) {
  const min = Math.min(row.low, 0)
  const max = Math.max(row.high, 0)
  const span = max - min || 1
  const at = (value: number) => ((value - min) / span) * 100
  return { from: at(row.low), to: at(row.high), entry: at(0), end: at(row.change) }
}
