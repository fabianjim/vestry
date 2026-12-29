import { describe, expect, it } from 'vitest'
import { associatedBehaviors, entryBehaviorsMap, resolveScorecard } from './insightStats'
import { demoReport, demoStats } from './insights.fixtures'

describe('resolveScorecard', () => {
  it('splits entry types and tags, attaches priced entries, and words sell hit counts as favorable', () => {
    const { byType, byTag } = resolveScorecard(demoStats.sinceEntry)
    expect(byType.map(r => [r.label, r.hitText, r.entries.map(e => e.entryId)])).toEqual([
      ['Buy', '1 of 2 positive', [21, 41]],
      ['Sell', '1 of 1 favorable', [31]],
    ])
    expect(byTag.map(r => [r.label, r.color, r.hitText])).toEqual([
      ['momentum', '#7eafe0', '1 of 2 positive'],
    ])
  })
})

describe('entryBehaviorsMap', () => {
  it('maps each referenced journal entry to the short names of its associated behaviors', () => {
    const map = entryBehaviorsMap(demoReport)
    expect(map.get(21)).toEqual(['Momentum chasing'])
    expect(map.get(31)).toEqual(['Emotional decisions'])
    expect(map.get(41)).toEqual(['Position sizing'])
    // deleted citations are omitted
    expect(map.get(22)).toBeUndefined()
  })
})

describe('associatedBehaviors', () => {
  it('builds one row per behavior in the report, with its entries and their results', () => {
    const rows = associatedBehaviors(demoReport, demoStats.sinceEntry)
    expect(rows.map(r => r.name)).toEqual(['Momentum chasing', 'Emotional decisions', 'Concentration risk', 'Position sizing'])
    expect(rows[0].entries[0]).toMatchObject({
      entryId: 21,
      ticker: 'NVDA',
      result: 0.15,
    })
  })

  it('uses no "·" separator in any helper output', () => {
    const { byType, byTag } = resolveScorecard(demoStats.sinceEntry)
    const rows = associatedBehaviors(demoReport, demoStats.sinceEntry)
    const allStrings = [
      ...byType.flatMap(r => [r.label, r.hitText]),
      ...byTag.flatMap(r => [r.label, r.hitText]),
      ...rows.flatMap(r => [r.title, r.name, r.countText, r.hitText ?? '', r.baselineText ?? '']),
    ]
    expect(allStrings.filter(s => s.includes('·'))).toEqual([])
  })
})
