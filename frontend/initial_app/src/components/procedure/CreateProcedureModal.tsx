import { useEffect, useMemo, useState } from 'react'
import { createProcedure, updateProcedure } from '../../api/procedureApi'
import type { ExperimentBlock, Procedure } from '../../types'
import {
  buildProcedurePayload,
  createBlock,
  duplicateBlock as cloneBlock,
  payloadBlocksToEditorBlocks,
  totalExperimentDurationHours,
} from '../../utils/experiment'
import ExperimentBlockEditor from '../experiment/ExperimentBlockEditor'
import ExperimentTimelinePreview from '../experiment/ExperimentTimelinePreview'

interface CreateProcedureModalProps {
  /** When set, the modal edits this procedure instead of creating a new one. */
  procedure?: Procedure
  /** Renders every field as non-editable and hides the save action. */
  readOnly?: boolean
  onClose: () => void
  onSaved: () => void
}

function CreateProcedureModal({ procedure, readOnly = false, onClose, onSaved }: CreateProcedureModalProps) {
  const isEditing = Boolean(procedure)
  const [name, setName] = useState(procedure?.name ?? '')
  const [description, setDescription] = useState(procedure?.description ?? '')
  const [blocks, setBlocks] = useState<ExperimentBlock[]>(() =>
    procedure ? payloadBlocksToEditorBlocks(procedure.procedure_json.blocks) : [createBlock()],
  )
  const [validationError, setValidationError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const totalDurationHours = useMemo(() => totalExperimentDurationHours(blocks), [blocks])

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKeyDown)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = previousOverflow
    }
  }, [onClose])

  function updateBlock(updated: ExperimentBlock) {
    setBlocks((prev) => prev.map((block) => (block.id === updated.id ? updated : block)))
  }

  function deleteBlock(id: string) {
    setBlocks((prev) => prev.filter((block) => block.id !== id))
  }

  function duplicateBlockAt(id: string) {
    setBlocks((prev) => {
      const index = prev.findIndex((block) => block.id === id)
      if (index === -1) return prev
      const next = [...prev]
      next.splice(index + 1, 0, cloneBlock(prev[index]))
      return next
    })
  }

  function moveBlock(id: string, direction: -1 | 1) {
    setBlocks((prev) => {
      const index = prev.findIndex((block) => block.id === id)
      const targetIndex = index + direction
      if (index === -1 || targetIndex < 0 || targetIndex >= prev.length) return prev
      const next = [...prev]
      ;[next[index], next[targetIndex]] = [next[targetIndex], next[index]]
      return next
    })
  }

  function addBlock() {
    setBlocks((prev) => [...prev, createBlock()])
  }

  async function handleSave() {
    const trimmedName = name.trim()

    if (!trimmedName) {
      setValidationError('Give the procedure a name.')
      return
    }
    if (blocks.length === 0 || blocks.every((block) => block.actions.length === 0)) {
      setValidationError('Add at least one block with an action.')
      return
    }
    if (totalDurationHours <= 0) {
      setValidationError('Every action needs a duration greater than zero.')
      return
    }

    setValidationError(null)
    setIsSubmitting(true)
    try {
      const payload = buildProcedurePayload({ name: trimmedName, description, blocks })
      if (procedure) {
        await updateProcedure(procedure.procedure_id, payload)
      } else {
        await createProcedure(payload)
      }
      onSaved()
      onClose()
    } catch (error) {
      console.error('Failed to save procedure:', error)
      setValidationError("Couldn't save the procedure. Check that the API server is running.")
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 px-4 py-8"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[960px] rounded-[14px] border border-border bg-surface shadow-[0_20px_60px_rgba(0,0,0,0.35)]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <h2 className="m-0 text-[1.15rem] font-semibold text-text">
            {readOnly ? 'View Procedure' : isEditing ? 'Edit Procedure' : 'Create Procedure'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-error bg-error leading-none text-white hover:opacity-85"
          >
            ✕
          </button>
        </div>

        <div className="max-h-[75vh] overflow-y-auto">
          <div className="flex flex-col gap-4 border-b border-border px-6 py-5">
            <label className="flex flex-col gap-1 text-[0.85rem] text-text-muted">
              Procedure Name
              <input
                type="text"
                value={name}
                readOnly={readOnly}
                onChange={(event) => setName(event.target.value)}
                placeholder="Light Soaking Protocol"
                className="rounded-md border border-border bg-surface px-3 py-2 text-[0.9rem] text-text read-only:cursor-not-allowed read-only:bg-surface-muted read-only:text-text-muted"
              />
            </label>

            <label className="flex flex-col gap-1 text-[0.85rem] text-text-muted">
              Description (optional)
              <textarea
                value={description}
                readOnly={readOnly}
                onChange={(event) => setDescription(event.target.value)}
                rows={2}
                placeholder="What this procedure is for, when to use it…"
                className="resize-y rounded-md border border-border bg-surface px-3 py-2 text-[0.9rem] text-text read-only:cursor-not-allowed read-only:resize-none read-only:bg-surface-muted read-only:text-text-muted"
              />
            </label>
          </div>

          <div className="border-b border-border px-6 py-5">
            <h3 className="mb-4 text-[0.8rem] font-semibold tracking-[0.05em] text-text-muted">PROTOCOL</h3>
            <div className="flex flex-col">
              {blocks.map((block, index) => (
                <div key={block.id}>
                  <ExperimentBlockEditor
                    block={block}
                    index={index}
                    isFirst={index === 0}
                    isLast={index === blocks.length - 1}
                    readOnly={readOnly}
                    onChange={updateBlock}
                    onDelete={() => deleteBlock(block.id)}
                    onDuplicate={() => duplicateBlockAt(block.id)}
                    onMoveUp={() => moveBlock(block.id, -1)}
                    onMoveDown={() => moveBlock(block.id, 1)}
                  />
                  {index < blocks.length - 1 && (
                    <div className="flex justify-center py-1 text-text-muted" aria-hidden="true">
                      ↓
                    </div>
                  )}
                </div>
              ))}
            </div>
            {!readOnly && (
              <button
                type="button"
                onClick={addBlock}
                className="mt-3 cursor-pointer rounded-md border border-dashed border-border px-4 py-2 text-[0.85rem] text-text hover:border-accent hover:text-accent"
              >
                + Add Block
              </button>
            )}
          </div>

          <div className="px-6 py-5">
            <h3 className="mb-3 text-[0.8rem] font-semibold tracking-[0.05em] text-text-muted">TIMELINE PREVIEW</h3>
            <ExperimentTimelinePreview blocks={blocks} />
            <p className="mt-2 text-[0.8rem] text-text-muted">Total duration: {totalDurationHours.toFixed(2)}h</p>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-border px-6 py-4">
          <span className="text-[0.8rem] text-error">{validationError}</span>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer rounded-lg border border-border bg-surface px-4 py-2 text-[0.9rem] text-text hover:bg-surface-muted"
            >
              {readOnly ? 'Close' : 'Cancel'}
            </button>
            {!readOnly && (
              <button
                type="button"
                onClick={handleSave}
                disabled={isSubmitting}
                className="cursor-pointer rounded-lg border border-border bg-accent px-4 py-2 text-[0.9rem] text-white disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isEditing ? 'Save Changes' : 'Create Procedure'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

export default CreateProcedureModal
