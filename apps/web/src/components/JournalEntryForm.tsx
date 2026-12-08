import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { journalApi } from '../services/api'
import { refreshJournal } from '../services/queryUpdates'
import { parseTagsFromBody } from '../utils/tagUtils'
import type { JournalEntryType } from '../types/journal'
import TagInput from './TagInput'

/** Composer for a new journal entry. `onSaved` runs once the entry is created. */
export default function JournalEntryForm({ onSaved, className = '' }: { onSaved?: () => void; className?: string }) {
  const client = useQueryClient()
  const [entryType, setEntryType] = useState<JournalEntryType>('INSIGHT')
  const [ticker, setTicker] = useState('')
  const [body, setBody] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const handleSubmit = async () => {
    if (!body.trim()) {
      setError('Please enter a note')
      return
    }
    const { body: finalBody, tags } = parseTagsFromBody(body)
    setSaving(true)
    setError('')
    try {
      await journalApi.createEntry({
        entryType,
        body: finalBody,
        ticker: ticker.trim().toUpperCase() || null,
        tags,
      })
      setBody('')
      setTicker('')
      setEntryType('INSIGHT')
      onSaved?.()
      await refreshJournal(client)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unexpected error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={`space-y-3 ${className}`}>
      <div className="flex gap-3 flex-wrap">
        <select
          value={entryType}
          onChange={(e) => setEntryType(e.target.value as JournalEntryType)}
          className="px-2 py-2 bg-background border border-border-control rounded-md text-foreground focus:outline-none focus:ring-2 focus:ring-primary text-sm"
        >
          <option value="INSIGHT">Insight</option>
          <option value="MARKET_EVENT">Market Event</option>
          <option value="BUY">Buy</option>
          <option value="SELL">Sell</option>
        </select>
        <input
          type="text"
          placeholder="Ticker (optional)"
          value={ticker}
          onChange={(e) => setTicker(e.target.value.toUpperCase())}
          className="px-2 py-2 bg-background border border-border-control rounded-md text-foreground placeholder-muted focus:outline-none focus:ring-2 focus:ring-primary text-sm w-32"
        />
      </div>
      <TagInput
        value={body}
        onChange={setBody}
        placeholder="Write your thoughts... Use #tag to add tags"
        rows={3}
      />
      <div className="flex gap-2">
        <button
          onClick={handleSubmit}
          disabled={saving || !body.trim()}
          className="px-3 py-2 bg-primary text-primary-foreground rounded-md hover:bg-primary-hover active:bg-primary-active transition-colors disabled:bg-disabled-background disabled:text-disabled-foreground disabled:cursor-not-allowed"
        >
          {saving ? 'Saving…' : 'Save Entry'}
        </button>
      </div>
      {error && <div className="text-error text-sm">{error}</div>}
    </div>
  )
}
