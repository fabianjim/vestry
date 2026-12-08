import { useQuery } from '@tanstack/react-query'
import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { journalQueries } from '../services/queries'
import type { JournalEntry } from '../types/journal'
import { useJournalSources } from '../hooks/useJournalSources'
import { useEntryExpansion } from '../hooks/useEntryExpansion'
import { useJournalEntryEditor } from '../hooks/useJournalEntryEditor'
import { ExpandAllButton } from './EntryExpandControls'
import JournalEntryCard from './JournalEntryCard'
import JournalEntryForm from './JournalEntryForm'
import DeleteEntryDialog from './DeleteEntryDialog'

interface JournalPanelProps {
  onEntryClick?: (entry: JournalEntry) => void
  onViewOnChart?: (entry: JournalEntry) => void
  onEntriesChange?: (entries: JournalEntry[]) => void
}

/** The dashboard shows only the newest entries; the Journal page holds the rest. */
export const DASHBOARD_ENTRY_LIMIT = 10

const EMPTY_ENTRIES: JournalEntry[] = []

export default function JournalPanel({ onEntryClick, onViewOnChart, onEntriesChange }: JournalPanelProps) {
  const entriesQuery = useQuery(journalQueries.entries())
  const entries = entriesQuery.data ?? EMPTY_ENTRIES
  const recent = entries.slice(0, DASHBOARD_ENTRY_LIMIT)
  const sources = useJournalSources(entries)
  const expansion = useEntryExpansion(recent.map((entry) => entry.id), false)
  const editor = useJournalEntryEditor()
  const [showNewEntry, setShowNewEntry] = useState(false)

  useEffect(() => {
    if (entriesQuery.data) onEntriesChange?.(entriesQuery.data)
  }, [entriesQuery.data, onEntriesChange])

  return (
    <div className="p-5 bg-surface rounded-lg border border-border">
      <div className="flex justify-between items-center mb-3">
        <h4 className="text-muted m-0">Recent Entries</h4>
        <div className="flex items-center gap-2">
          {recent.length > 0 && (
            <ExpandAllButton anyExpanded={expansion.anyExpanded} onClick={expansion.toggleAll} className="p-2" />
          )}
          <button
            onClick={() => setShowNewEntry((prev) => !prev)}
            className="px-3 py-2 bg-primary text-primary-foreground rounded-md hover:bg-primary-hover active:bg-primary-active transition-colors text-sm"
          >
            {showNewEntry ? 'Cancel' : 'New Entry'}
          </button>
        </div>
      </div>

      {showNewEntry && <JournalEntryForm onSaved={() => setShowNewEntry(false)} className="mb-4" />}

      {entriesQuery.error && <div className="text-error mb-4">{entriesQuery.error.message}</div>}

      {recent.length === 0 ? (
        <div className="text-muted italic">No journal entries yet.</div>
      ) : (
        <div className="flex flex-col gap-3">
          {recent.map((entry) => (
            <JournalEntryCard
              key={entry.id}
              variant="panel"
              entry={entry}
              expanded={expansion.isExpanded(entry.id)}
              onToggle={() => expansion.toggle(entry.id)}
              source={entry.sourceEntryId != null ? sources.get(entry.sourceEntryId) : undefined}
              editor={editor}
              onClick={() => onEntryClick?.(entry)}
              onViewOnChart={onViewOnChart && (() => onViewOnChart(entry))}
            />
          ))}
        </div>
      )}

      {entries.length > DASHBOARD_ENTRY_LIMIT && (
        <Link to="/journal" className="inline-block mt-4 text-sm text-primary hover:underline">
          View all {entries.length} entries
        </Link>
      )}

      <DeleteEntryDialog editor={editor} />
    </div>
  )
}
