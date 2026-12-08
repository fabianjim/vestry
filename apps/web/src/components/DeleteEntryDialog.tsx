import type { JournalEntryEditor } from '../hooks/useJournalEntryEditor'

export default function DeleteEntryDialog({ editor }: { editor: JournalEntryEditor }) {
  if (editor.deleteId == null) return null
  return (
    <div
      className="fixed inset-0 bg-overlay flex justify-center items-center z-50"
      onClick={(e) => {
        if (e.target === e.currentTarget) editor.cancelDelete()
      }}
    >
      <div role="dialog" aria-modal="true" aria-labelledby="delete-entry-title" className="bg-elevated p-5 md:p-6 max-h-[90dvh] overflow-y-auto rounded-lg shadow-floating w-11/12 max-w-sm border border-border">
        <h3 id="delete-entry-title" className="text-lg font-130 mt-0 mb-4">Delete Journal Entry</h3>
        <p className="text-secondary mb-6">Are you sure you want to delete this journal entry? This action cannot be undone. Any linked reflections will become insights and lose their comparison with this entry.</p>
        <div className="flex justify-end gap-2">
          <button
            onClick={editor.cancelDelete}
            className="px-3 py-2 bg-surface border border-border rounded-md hover:bg-surface-hover active:bg-surface-active transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={() => { void editor.confirmDelete() }}
            disabled={editor.saving}
            className="px-3 py-2 bg-error text-primary-foreground rounded-md hover:bg-error-hover transition-colors disabled:bg-disabled-background disabled:text-disabled-foreground disabled:cursor-not-allowed"
          >
            {editor.saving ? 'Deleting…' : 'Delete'}
          </button>
        </div>
        {editor.deleteError && <div className="text-error mt-3 text-sm">{editor.deleteError}</div>}
      </div>
    </div>
  )
}
