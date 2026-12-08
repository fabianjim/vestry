import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { journalApi } from '../services/api'
import { refreshJournal } from '../services/queryUpdates'
import { parseTagsFromBody } from '../utils/tagUtils'
import type { JournalEntry } from '../types/journal'

const errorMessage = (e: unknown) => e instanceof Error ? e.message : 'Unexpected error'

/** Inline edit and confirmed delete for a list of journal entries. */
export function useJournalEntryEditor({ onUpdated, onDeleted }: {
  onUpdated?: (entry: JournalEntry) => void
  onDeleted?: (id: number) => void
} = {}) {
  const client = useQueryClient()
  const [editingId, setEditingId] = useState<number | null>(null)
  const [body, setBody] = useState('')
  const [error, setError] = useState('')
  const [deleteId, setDeleteId] = useState<number | null>(null)
  const [deleteError, setDeleteError] = useState('')
  const [saving, setSaving] = useState(false)

  const cancel = () => {
    setEditingId(null)
    setBody('')
    setError('')
  }

  return {
    editingId,
    body,
    setBody,
    error,
    saving,
    deleteId,
    deleteError,
    start: (entry: JournalEntry) => {
      setEditingId(entry.id)
      setBody(entry.body)
      setError('')
    },
    cancel,
    save: async () => {
      if (editingId == null) return
      if (!body.trim()) {
        setError('Please enter a note')
        return
      }
      const { body: finalBody, tags } = parseTagsFromBody(body)
      setSaving(true)
      try {
        const updated = await journalApi.updateEntry(editingId, { body: finalBody, tags }) as JournalEntry
        onUpdated?.(updated)
        cancel()
        await refreshJournal(client)
      } catch (e) {
        setError(errorMessage(e))
      } finally {
        setSaving(false)
      }
    },
    requestDelete: (id: number) => {
      setDeleteId(id)
      setDeleteError('')
    },
    cancelDelete: () => setDeleteId(null),
    confirmDelete: async () => {
      if (deleteId == null) return
      setSaving(true)
      try {
        await journalApi.deleteEntry(deleteId)
        onDeleted?.(deleteId)
        setDeleteId(null)
        await refreshJournal(client)
      } catch (e) {
        setDeleteError(errorMessage(e))
      } finally {
        setSaving(false)
      }
    },
  }
}

export type JournalEntryEditor = ReturnType<typeof useJournalEntryEditor>
