import { JOURNAL_STYLES } from '../constants/journalStyles'
import type {
  Behavior, BehaviorReport, EntryResult, HorizonStats, StatsGroupMember, StatsScoreRow,
} from '../types/insights'
import type { JournalEntryType } from '../types/journal'
import { behaviorName, behaviorTitle, consequence, shownBehaviors, signedPercent, type Result } from './insights'

const KNOWN_TYPES = new Set<string>(['BUY', 'SELL', 'INSIGHT', 'REFLECTION', 'MARKET_EVENT'])

const isEntryType = (value: string): value is JournalEntryType => KNOWN_TYPES.has(value)

const countWords = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

export type ResolvedScoreRow = {
  key: string
  kind: 'TYPE' | 'TAG'
  label: string
  entryType: JournalEntryType | null
  color: string | null
  count: number
  positive: number
  hitText: string
  average: number
  entries: EntryResult[]
}

/** Splits a horizon's scorecard into entry-type rows and tag rows, attaching each row's priced entries. */
export function resolveScorecard(horizon: HorizonStats): {
  byType: ResolvedScoreRow[]
  byTag: ResolvedScoreRow[]
} {
  const byId = new Map(horizon.entries.map(entry => [entry.entryId, entry]))
  const toRow = (row: StatsScoreRow): ResolvedScoreRow | null => {
    if (row.kind === 'TYPE' && !isEntryType(row.name)) return null
    const entryType = row.kind === 'TYPE' && isEntryType(row.name) ? row.name : null
    const label = entryType ? JOURNAL_STYLES[entryType].label : row.name
    const entries = row.entryIds.flatMap(id => byId.get(id) ?? [])
    const hitVerb = entryType === 'SELL' ? 'favorable' : 'positive'
    return {
      key: `${row.kind}:${row.name}`,
      kind: row.kind,
      label,
      entryType,
      color: entryType ? JOURNAL_STYLES[entryType].color : row.color,
      count: row.count,
      positive: row.positive,
      hitText: `${row.positive} of ${row.count} ${hitVerb}`,
      average: row.average,
      entries,
    }
  }
  const byType: ResolvedScoreRow[] = []
  const byTag: ResolvedScoreRow[] = []
  for (const raw of horizon.scorecard) {
    const resolved = toRow(raw)
    if (!resolved) continue
    if (resolved.kind === 'TYPE') byType.push(resolved)
    else byTag.push(resolved)
  }
  return { byType, byTag }
}

/** Maps each journal entry ID referenced in the active report to the short names of the behaviors it backs. */
export function entryBehaviorsMap(report: Pick<BehaviorReport, 'behaviors'> | undefined): Map<number, string[]> {
  const map = new Map<number, string[]>()
  if (!report) return map
  const add = (entryId: number, name: string) => {
    if (!name) return
    const current = map.get(entryId) ?? []
    if (!current.includes(name)) map.set(entryId, [...current, name])
  }
  for (const behavior of shownBehaviors(report.behaviors)) {
    const name = behaviorName(behavior)
    for (const citation of behavior.citations) {
      if (citation.entryExists) add(citation.entryId, name)
    }
    for (const entry of behavior.entries) {
      if (entry.entryExists) add(entry.entryId, name)
    }
  }
  return map
}

export type LinkedEntryItem = {
  entryId: number
  ticker: string | null
  entryType: JournalEntryType | null
  timestamp: string | null
  result: number | null
}

export type AssociatedBehaviorRow = {
  key: string
  title: string
  name: string
  reportIndex: number | null
  countText: string
  hitText: string | null
  avgReturn: number | null
  pnl: number | null
  baselineText: string | null
  entries: LinkedEntryItem[]
  members: StatsGroupMember[]
}

function reportBehaviorRow(
  behavior: Behavior,
  reportIndex: number,
  pricedById: Map<number, EntryResult>,
): AssociatedBehaviorRow {
  const { group, baseline }: { group: Result | null; baseline: Result | null } = consequence(behavior)
  const cited = behavior.citations.filter(c => c.entryExists).map(c => c.entryId)
  const seen = new Set<number>()
  const entries: LinkedEntryItem[] = []

  for (const e of behavior.entries) {
    if (!e.entryExists || seen.has(e.entryId)) continue
    seen.add(e.entryId)
    const priced = pricedById.get(e.entryId)
    const entryType = e.entryType && isEntryType(e.entryType) ? e.entryType : priced?.entryType ?? null
    entries.push({
      entryId: e.entryId,
      ticker: e.ticker ?? priced?.ticker ?? null,
      entryType,
      timestamp: e.timestamp ?? priced?.timestamp ?? null,
      result: priced ? priced.result : null,
    })
  }
  for (const entryId of cited) {
    if (seen.has(entryId)) continue
    seen.add(entryId)
    const priced = pricedById.get(entryId)
    entries.push({
      entryId,
      ticker: priced?.ticker ?? null,
      entryType: priced?.entryType ?? null,
      timestamp: priced?.timestamp ?? null,
      result: priced ? priced.result : null,
    })
  }

  const members: StatsGroupMember[] = behavior.trades
    .filter(t => t.tradeExists && t.ticker && t.side && t.shares != null && t.price != null && t.timestamp)
    .map(t => ({
      tradeId: t.tradeId,
      ticker: t.ticker!,
      side: t.side!,
      shares: t.shares!,
      price: t.price!,
      timestamp: t.timestamp!,
      result: null,
      change: null,
      asOf: null,
      entryId: null,
    }))

  const baselineText = baseline?.known
    ? `Against ${signedPercent(baseline.known.avgReturn)} across ${baseline.label.toLowerCase()}`
    : null

  return {
    key: `report:${behavior.kind}:${behavior.subject ?? ''}`,
    title: behaviorTitle(behavior),
    name: behaviorName(behavior),
    reportIndex,
    countText: group ? group.label : countWords(entries.length, 'entry', 'entries'),
    hitText: group?.known ? group.known.detail : null,
    avgReturn: group?.known ? group.known.avgReturn : null,
    pnl: group?.known ? group.known.pnl : null,
    baselineText,
    entries,
    members,
  }
}

/** Builds the "Entries by associated behavior" rows from the behaviors in Hindsight's active report. */
export function associatedBehaviors(
  report: BehaviorReport | undefined,
  horizon: HorizonStats | undefined,
): AssociatedBehaviorRow[] {
  const pricedById = new Map((horizon?.entries ?? []).map(entry => [entry.entryId, entry]))
  const shown = report ? shownBehaviors(report.behaviors) : []
  return shown.map((b, index) => reportBehaviorRow(b, index, pricedById))
}
