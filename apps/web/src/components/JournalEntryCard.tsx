import { JOURNAL_STYLES, journalBadge } from '../constants/journalStyles'
import type { JournalEntry, Tag } from '../types/journal'
import type { JournalEntryEditor } from '../hooks/useJournalEntryEditor'
import { formatDateTime, isTradingHours } from '../utils/dateUtils'
import { getDisplayBody } from '../utils/tagUtils'
import TagInput from './TagInput'
import TagPills from './TagPills'
import JournalSourceQuote from './JournalSourceQuote'
import { EntryToggleButton } from './EntryExpandControls'
import { Collapsible, CollapsibleText } from './Collapsible'

interface JournalEntryCardProps {
  entry: JournalEntry
  expanded: boolean
  onToggle: () => void
  /** The entry a reflection looks back on, from `useJournalSources`. */
  source: JournalEntry | null | undefined
  editor: JournalEntryEditor
  onClick?: () => void
  onTagClick?: (tag: Tag) => void
  onViewOnChart?: () => void
  /** `page` sits on the page background; `panel` sits inside a surface panel. */
  variant?: 'page' | 'panel'
}

const actionButton = 'px-2.5 py-1 text-xs bg-surface border border-border rounded transition-colors pointer-coarse:min-h-[40px] pointer-coarse:px-3'

export default function JournalEntryCard({
  entry, expanded: expandedProp, onToggle, source, editor, onClick, onTagClick, onViewOnChart, variant = 'page',
}: JournalEntryCardProps) {
  const editing = editor.editingId === entry.id
  const expanded = expandedProp || editing
  const surface = variant === 'page' ? 'p-4 bg-surface rounded-lg' : 'p-3 bg-background rounded-md'

  return (
    <div
      onClick={onClick}
      className={`relative group ${surface} border border-border-subtle cursor-pointer hover:bg-surface-hover active:bg-surface-active transition-colors`}
    >
      <div className="flex justify-between items-start mb-1">
        <div className="flex items-center gap-2">
          <span className={journalBadge(entry.entryType)}>
            {JOURNAL_STYLES[entry.entryType].label}
          </span>
          {entry.ticker && (
            <span className="text-xs font-130 text-foreground">{entry.ticker}</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted">{formatDateTime(entry.timestamp)}</span>
          <EntryToggleButton expanded={expanded} onToggle={onToggle} />
        </div>
      </div>
      {(entry.priceSnapshot != null || entry.entryType === 'REFLECTION') && (
        <Collapsible open={expanded}>
          <div className="text-xs text-muted mb-1">
            Snapshot: {entry.priceSnapshot != null && entry.priceSnapshot > 0 ? `$${entry.priceSnapshot.toFixed(2)}` : '—'}
          </div>
          {entry.entryType === 'REFLECTION' && entry.sourceEntryId != null && (
            <JournalSourceQuote source={source} />
          )}
        </Collapsible>
      )}
      {editing ? (
        <div onClick={(e) => e.stopPropagation()}>
          <TagInput
            value={editor.body}
            onChange={editor.setBody}
            rows={3}
            className="bg-transparent text-sm text-foreground border-none focus:ring-0 resize-none"
          />
          <div className="flex gap-2 mt-2">
            <button
              onClick={() => { void editor.save() }}
              disabled={editor.saving}
              className="px-3 py-1.5 bg-primary text-primary-foreground text-xs rounded-md hover:bg-primary-hover active:bg-primary-active transition-colors disabled:bg-disabled-background disabled:text-disabled-foreground disabled:cursor-not-allowed pointer-coarse:min-h-[40px]"
            >
              {editor.saving ? 'Saving…' : 'Save'}
            </button>
            <button
              onClick={editor.cancel}
              className="px-3 py-1.5 bg-surface border border-border text-foreground text-xs rounded-md hover:bg-surface-hover active:bg-surface-active transition-colors pointer-coarse:min-h-[40px]"
            >
              Cancel
            </button>
          </div>
          {editor.error && <div className="text-error text-xs mt-1">{editor.error}</div>}
        </div>
      ) : (
        <>
          <CollapsibleText open={expanded} className="text-sm text-foreground whitespace-pre-wrap">{getDisplayBody(entry.body)}</CollapsibleText>
          <Collapsible open={expanded}>
            <TagPills tags={entry.tags} onTagClick={onTagClick} />
            <div className={`absolute bottom-2 right-2 flex gap-1.5 ${expanded ? '' : 'pointer-fine:invisible'} opacity-0 group-hover:opacity-100 pointer-coarse:opacity-100 pointer-coarse:static pointer-coarse:mt-3 pointer-coarse:justify-end transition-opacity`}>
              {onViewOnChart && (entry.entryType === 'BUY' || entry.entryType === 'SELL') && isTradingHours(entry.timestamp) && (
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    onViewOnChart()
                  }}
                  className={`${actionButton} text-foreground hover:bg-surface-hover active:bg-surface-active`}
                  title="View on chart"
                >
                  View
                </button>
              )}
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  editor.start(entry)
                }}
                className={`${actionButton} text-primary hover:text-primary-hover hover:bg-surface-hover active:bg-surface-active`}
                title="Edit"
              >
                Edit
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  editor.requestDelete(entry.id)
                }}
                className={`${actionButton} text-error hover:text-error hover:bg-error/10`}
                title="Delete"
              >
                Delete
              </button>
            </div>
          </Collapsible>
        </>
      )}
    </div>
  )
}
