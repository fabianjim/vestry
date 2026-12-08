import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { journalQueries } from '../services/queries'
import { useState, useEffect, useRef, useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { JournalEntry, JournalEntryType, JournalFilters, Tag } from '../types/journal'
import { dateSelectionFilters, validDateKey } from '../utils/calendarSelection'
import CalendarView from '../components/CalendarView'
import JournalFilterBar from '../components/JournalFilterBar'
import JournalDetailPanel from '../components/JournalDetailPanel'
import JournalEntryCard from '../components/JournalEntryCard'
import JournalEntryForm from '../components/JournalEntryForm'
import DeleteEntryDialog from '../components/DeleteEntryDialog'
import { useJournalSources } from '../hooks/useJournalSources'
import { useJournalEntryEditor } from '../hooks/useJournalEntryEditor'
import { usePresenceList } from '../hooks/usePresenceList'
import StackItem from '../components/StackItem'
import { ExpandAllButton } from '../components/EntryExpandControls'
import { useEntryExpansion } from '../hooks/useEntryExpansion'

const EMPTY_ENTRIES: JournalEntry[] = []
const EMPTY_TAGS: Tag[] = []

export default function JournalPage() {
  const [searchParams, setSearchParams] = useSearchParams()

  const filters = useMemo<JournalFilters>(() => {
    const dates = searchParams.getAll('dates').filter(validDateKey)
    const from = searchParams.get('from') || undefined
    const to = searchParams.get('to') || undefined
    const types = searchParams.getAll('types') as JournalEntryType[]
    const tagIds = searchParams.getAll('tagIds').map((id) => parseInt(id, 10))
    const query = searchParams.get('query') || searchParams.get('ticker') || undefined
    return {
      dates: dates.length ? dates : undefined,
      from,
      to,
      types: types.length > 0 ? types : undefined,
      tagIds: tagIds.length > 0 ? tagIds : undefined,
      query,
    }
  }, [searchParams])

  // Keep the current list on screen while a new filter loads, so entries slide instead of blanking.
  const entriesQuery = useQuery({ ...journalQueries.entries(filters), placeholderData: keepPreviousData })
  const entries = entriesQuery.data ?? EMPTY_ENTRIES
  const presence = usePresenceList(entries)
  const sources = useJournalSources(entries)
  const expansion = useEntryExpansion(entries.map((entry) => entry.id), true)
  const tagsQuery = useQuery(journalQueries.tags())
  const allTags = tagsQuery.data ?? EMPTY_TAGS
  const loading = entriesQuery.isPending
  const [showNewEntry, setShowNewEntry] = useState(false)
  const [selectedEntry, setSelectedEntry] = useState<JournalEntry | null>(null)
  const editor = useJournalEntryEditor({
    onUpdated: (updated) => setSelectedEntry(current => current?.id === updated.id ? updated : current),
    onDeleted: () => setSelectedEntry(null),
  })
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    document.title = 'Journal'
  }, [])

  const updateFilters = (newFilters: JournalFilters) => {
    const params = new URLSearchParams()
    newFilters.dates?.forEach(date => params.append('dates', date))
    if (newFilters.from) params.set('from', newFilters.from)
    if (newFilters.to) params.set('to', newFilters.to)
    newFilters.types?.forEach((t) => params.append('types', t))
    newFilters.tagIds?.forEach((id) => params.append('tagIds', id.toString()))
    if (newFilters.query) params.set('query', newFilters.query)
    setSearchParams(params, { replace: true })
  }

  const handleDateSelection = (dates: string[]) => {
    updateFilters({ ...filters, ...dateSelectionFilters(dates) })
  }

  return (
    <div className="max-w-6xl mx-auto mt-6 px-3 mb-8">

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-y-6 mb-6">
        <div className="lg:col-span-2 p-4">
          <JournalFilterBar
            filters={filters}
            availableTags={allTags}
            onChange={updateFilters}
          />
        </div>

        <div className="lg:row-span-2 lg:self-start p-4 bg-surface rounded-lg border border-border">
          <CalendarView
            onSelectionChange={handleDateSelection}
            filters={filters}
            className="border-0 p-0"
          />
        </div>

        <div className="lg:col-span-2 lg:pr-6 space-y-3">
          <div className="flex justify-between items-center">
            <span className="text-sm text-muted">
              {entries.length} {entries.length === 1 ? 'entry' : 'entries'}
            </span>
            <div className="flex items-center gap-2">
              {entries.length > 0 && (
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

          {showNewEntry && (
            <JournalEntryForm
              onSaved={() => {
                setShowNewEntry(false)
                updateFilters({})
              }}
              className="p-4 bg-surface rounded-lg border border-border"
            />
          )}

          <div ref={listRef} className="space-y-3">
            {(entriesQuery.error || tagsQuery.error) && <div className="text-error">{(entriesQuery.error ?? tagsQuery.error)?.message}</div>}
            {loading && entries.length === 0 && (
              <div className="text-muted">Loading entries...</div>
            )}

            {presence.length === 0 && !loading && !entriesQuery.error && (
              <div className="text-muted italic">No journal entries match your filters.</div>
            )}

            <div>
              {presence.map(({ item: entry, status }) => (
                <StackItem key={entry.id} show={status === 'shown'} gap="pb-3">
                  <JournalEntryCard
                    entry={entry}
                    expanded={expansion.isExpanded(entry.id)}
                    onToggle={() => expansion.toggle(entry.id)}
                    source={entry.sourceEntryId != null ? sources.get(entry.sourceEntryId) : undefined}
                    editor={editor}
                    onClick={() => !editor.editingId && setSelectedEntry(entry)}
                    onTagClick={(tag) => {
                      const current = filters.tagIds || []
                      if (!current.includes(tag.id)) {
                        updateFilters({ ...filters, tagIds: [...current, tag.id] })
                      }
                    }}
                  />
                </StackItem>
              ))}
            </div>
          </div>
        </div>
      </div>

      <DeleteEntryDialog editor={editor} />

      {selectedEntry && (
        <JournalDetailPanel
          key={selectedEntry.id}
          entry={selectedEntry}
          onEntryCreated={setSelectedEntry}
          onClose={() => setSelectedEntry(null)}
          onEntryClick={(entry) => setSelectedEntry(entry)}
        />
      )}
    </div>
  )
}
