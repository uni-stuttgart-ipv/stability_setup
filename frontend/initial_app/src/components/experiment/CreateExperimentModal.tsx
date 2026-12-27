import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { activateExperiment, createExperiment } from '../../api/experimentApi'
import { fetchProcedures } from '../../api/procedureApi'
import { payloadBlocksToEditorBlocks, totalPayloadDurationHours } from '../../utils/experiment'
import { toLocalInputValue } from '../../utils/timeRange'
import ExperimentTimelinePreview from './ExperimentTimelinePreview'

interface CreateExperimentModalProps {
  deviceId: string
  deviceLabel: string
  onClose: () => void
  onCreated?: () => void
}

type RunMode = 'now' | 'at'

const RUN_MODE_LABEL: Record<RunMode, string> = {
  now: 'Run Now',
  at: 'Run At…',
}

function CreateExperimentModal({ deviceId, deviceLabel, onClose, onCreated }: CreateExperimentModalProps) {
  const [name, setName] = useState('')
  const [runMode, setRunMode] = useState<RunMode>('now')
  const [runMenuOpen, setRunMenuOpen] = useState(false)
  const runMenuRef = useRef<HTMLDivElement>(null)
  const [startTime, setStartTime] = useState(() => toLocalInputValue(new Date()))
  const [procedureId, setProcedureId] = useState('')
  const [validationError, setValidationError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const proceduresQuery = useQuery({
    queryKey: ['procedures'],
    queryFn: fetchProcedures,
  })
  const procedures = useMemo(() => proceduresQuery.data ?? [], [proceduresQuery.data])

  // Default to the first procedure once the list loads, so there's always a valid
  // selection if one exists, without needing a separate effect just to seed state.
  const effectiveProcedureId = procedureId || procedures[0]?.procedure_id || ''

  const selectedProcedure = useMemo(
    () => procedures.find((procedure) => procedure.procedure_id === effectiveProcedureId),
    [procedures, effectiveProcedureId],
  )

  const totalDurationHours = useMemo(
    () => (selectedProcedure ? totalPayloadDurationHours(selectedProcedure.procedure_json.blocks) : 0),
    [selectedProcedure],
  )

  const previewBlocks = useMemo(
    () => (selectedProcedure ? payloadBlocksToEditorBlocks(selectedProcedure.procedure_json.blocks) : []),
    [selectedProcedure],
  )

  // The server computes the authoritative end_time; this is just a live preview,
  // only relevant once a start time is actually chosen (runMode === 'at').
  const endTime = useMemo(() => {
    const start = new Date(startTime)
    if (!startTime || Number.isNaN(start.getTime()) || totalDurationHours <= 0) return ''
    return toLocalInputValue(new Date(start.getTime() + totalDurationHours * 60 * 60_000))
  }, [startTime, totalDurationHours])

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

  useEffect(() => {
    function handlePointerDown(event: MouseEvent) {
      if (runMenuRef.current && !runMenuRef.current.contains(event.target as Node)) {
        setRunMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handlePointerDown)
    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [])

  async function handleRun() {
    const trimmedName = name.trim()

    if (!trimmedName) {
      setValidationError('Give the experiment a name.')
      return
    }
    if (runMode === 'at' && !startTime) {
      setValidationError('Set a start time.')
      return
    }
    if (runMode === 'at' && new Date(startTime) <= new Date()) {
      setValidationError('Pick a start time in the future.')
      return
    }
    if (!effectiveProcedureId) {
      setValidationError('Pick a procedure.')
      return
    }

    setValidationError(null)
    setIsSubmitting(true)
    try {
      const startIso = runMode === 'now' ? new Date().toISOString() : new Date(startTime).toISOString()
      const experiment = await createExperiment({
        name: trimmedName,
        device_id: deviceId,
        start_time: startIso,
        procedure_id: effectiveProcedureId,
      })
      // Both "Run Now" and "Run At" hand the experiment straight to the scheduler --
      // for a future start time it simply waits to fire the first action, so there's
      // no separate INACTIVE "created but not running" state to leave the user in.
      await activateExperiment(experiment.experiment_id)
      onCreated?.()
      onClose()
    } catch (error) {
      console.error('Failed to run experiment:', error)
      setValidationError("Couldn't start the experiment. Check that the API server is running.")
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
        className="w-full max-w-[640px] rounded-[14px] border border-border bg-surface shadow-[0_20px_60px_rgba(0,0,0,0.35)]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <h2 className="m-0 text-[1.15rem] font-semibold text-text">Run Experiment</h2>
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
          <div className="flex flex-col gap-4 px-6 py-5">
            <label className="flex flex-col gap-1 text-[0.85rem] text-text-muted">
              Experiment Name
              <input
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Long-Term Stability Test"
                className="rounded-md border border-border bg-surface px-3 py-2 text-[0.9rem] text-text"
              />
            </label>

            <label className="flex max-w-xs flex-col gap-1 text-[0.85rem] text-text-muted">
              Setup / Device
              <input
                type="text"
                value={deviceLabel}
                readOnly
                className="cursor-not-allowed rounded-md border border-border bg-surface-muted px-3 py-2 text-[0.9rem] text-text-muted"
              />
            </label>

            <label className="flex flex-col gap-1 text-[0.85rem] text-text-muted">
              Procedure
              {proceduresQuery.isPending ? (
                <span className="text-[0.85rem] text-text-muted">Loading procedures…</span>
              ) : procedures.length === 0 ? (
                <span className="text-[0.85rem] text-error">
                  No procedures yet —{' '}
                  <Link to="/procedures" className="underline">
                    create one first
                  </Link>
                  .
                </span>
              ) : (
                <select
                  value={effectiveProcedureId}
                  onChange={(event) => setProcedureId(event.target.value)}
                  className="cursor-pointer rounded-md border border-border bg-surface px-3 py-2 text-[0.9rem] text-text"
                >
                  {procedures.map((procedure) => (
                    <option key={procedure.procedure_id} value={procedure.procedure_id}>
                      {procedure.name}
                    </option>
                  ))}
                </select>
              )}
            </label>

            {runMode === 'at' && (
              <div className="flex flex-wrap gap-4">
                <label className="flex min-w-[220px] flex-1 flex-col gap-1 text-[0.85rem] text-text-muted">
                  Start Time
                  <input
                    type="datetime-local"
                    value={startTime}
                    min={toLocalInputValue(new Date())}
                    onChange={(event) => setStartTime(event.target.value)}
                    className="rounded-md border border-border bg-surface px-3 py-2 text-[0.9rem] text-text [font-variant-numeric:tabular-nums]"
                  />
                </label>
                <label className="flex min-w-[220px] flex-1 flex-col gap-1 text-[0.85rem] text-text-muted">
                  End Time (estimated)
                  <input
                    type="datetime-local"
                    value={endTime}
                    readOnly
                    className="cursor-not-allowed rounded-md border border-border bg-surface-muted px-3 py-2 text-[0.9rem] text-text-muted [font-variant-numeric:tabular-nums]"
                  />
                </label>
              </div>
            )}
          </div>

          {selectedProcedure && (
            <div className="border-t border-border px-6 py-5">
              <h3 className="mb-3 text-[0.8rem] font-semibold tracking-[0.05em] text-text-muted">TIMELINE PREVIEW</h3>
              <ExperimentTimelinePreview blocks={previewBlocks} />
              <p className="mt-2 text-[0.8rem] text-text-muted">Total duration: {totalDurationHours.toFixed(2)}h</p>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-border px-6 py-4">
          <span className="text-[0.8rem] text-error">{validationError}</span>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer rounded-lg border border-border bg-surface px-4 py-2 text-[0.9rem] text-text hover:bg-surface-muted"
            >
              Cancel
            </button>

            <div className="relative inline-flex" ref={runMenuRef}>
              <button
                type="button"
                onClick={handleRun}
                disabled={isSubmitting || procedures.length === 0}
                className="min-w-[110px] cursor-pointer rounded-l-lg border border-border bg-accent px-4 py-2 text-center text-[0.9rem] text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSubmitting ? 'Starting…' : RUN_MODE_LABEL[runMode]}
              </button>
              <button
                type="button"
                onClick={() => setRunMenuOpen((open) => !open)}
                disabled={isSubmitting || procedures.length === 0}
                aria-haspopup="listbox"
                aria-expanded={runMenuOpen}
                aria-label="Choose when to run"
                className="cursor-pointer rounded-r-lg border border-y border-r border-border border-l border-l-white/20 bg-accent px-2 py-2 text-[0.7rem] text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
              >
                ▾
              </button>
              {runMenuOpen && (
                <div
                  className="absolute bottom-[calc(100%+0.4rem)] right-0 z-20 min-w-[180px] rounded-[10px] border border-border bg-surface p-[0.35rem] shadow-[0_8px_24px_rgba(0,0,0,0.12)]"
                  role="listbox"
                >
                  {(Object.keys(RUN_MODE_LABEL) as RunMode[]).map((mode) => (
                    <button
                      type="button"
                      key={mode}
                      className="flex w-full cursor-pointer items-center gap-[0.55rem] rounded-md border-0 bg-transparent px-2 py-[0.4rem] text-left text-[0.85rem] text-text hover:bg-surface-muted"
                      role="option"
                      aria-selected={mode === runMode}
                      onClick={() => {
                        setRunMode(mode)
                        setRunMenuOpen(false)
                      }}
                    >
                      <span className="inline-flex w-4 justify-center text-base font-bold text-accent" aria-hidden="true">
                        {mode === runMode ? '✓' : ''}
                      </span>
                      <span>{RUN_MODE_LABEL[mode]}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default CreateExperimentModal
