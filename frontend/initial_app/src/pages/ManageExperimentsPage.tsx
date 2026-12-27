import { useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  activateExperiment,
  deleteExperiment,
  fetchExperiments,
  pauseExperiment,
  stopExperiment,
} from '../api/experimentApi'
import { fetchProcedures } from '../api/procedureApi'
import BackLink from '../components/layout/BackLink'
import Page from '../components/layout/Page'
import type { ExperimentStatus } from '../types'
import { deviceIdForSetup } from '../utils/device'

const DELETABLE_STATUSES: ExperimentStatus[] = ['INACTIVE', 'STOPPED', 'COMPLETED']

const STATUS_CLASS: Record<ExperimentStatus, string> = {
  ACTIVE: 'border-online text-online',
  PAUSED: 'border-offline text-offline',
  INACTIVE: 'border-border text-text-muted',
  STOPPING: 'border-error text-error',
  STOPPED: 'border-border text-text-muted',
  COMPLETING: 'border-accent text-accent',
  COMPLETED: 'border-online text-online',
}

const HEADER_CLASS =
  'whitespace-nowrap border border-border bg-surface-muted px-[0.9rem] py-[0.6rem] text-left text-[0.72rem] font-semibold tracking-[0.03em] text-text-muted'
const CELL_CLASS = 'whitespace-nowrap border border-border px-[0.9rem] py-[0.6rem] text-left text-[0.85rem]'

// The backend stores created_at as naive UTC, so tag it as UTC before parsing
// or the browser would read it as local time.
function parseBackendDate(value: string): Date {
  return new Date(/[zZ]|[+-]\d{2}:\d{2}$/.test(value) ? value : `${value}Z`)
}

function DateTimeCell({ value }: { value: string }) {
  const date = parseBackendDate(value)
  if (Number.isNaN(date.getTime())) return <>{value}</>

  const dateLabel = date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  const weekdayLabel = date.toLocaleDateString(undefined, { weekday: 'long' })
  const timeLabel = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

  return (
    <div className="leading-tight">
      <div className="font-semibold text-text-muted">{dateLabel}</div>
      <div className="text-[0.72rem] text-text-muted">{weekdayLabel}</div>
      <div className="font-semibold text-accent">{timeLabel}</div>
    </div>
  )
}

function ExperimentRowMenu({ canDelete, onDelete }: { canDelete: boolean; onDelete: () => void }) {
  const [isOpen, setIsOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function handlePointerDown(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }
    document.addEventListener('mousedown', handlePointerDown)
    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [])

  return (
    <div className="relative" ref={menuRef}>
      <button
        type="button"
        onClick={() => setIsOpen((open) => !open)}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-label="Experiment options"
        className="cursor-pointer rounded-md border-0 bg-transparent px-2 py-1 text-text-muted hover:bg-surface-muted hover:text-text"
      >
        ⋮
      </button>
      {isOpen && (
        <div className="absolute top-[calc(100%+0.3rem)] right-0 z-20 min-w-[140px] rounded-lg border border-border bg-surface p-1 shadow-[0_8px_24px_rgba(0,0,0,0.12)]">
          <button
            type="button"
            disabled={!canDelete}
            title={canDelete ? undefined : 'Stop the experiment before deleting it'}
            onClick={() => {
              setIsOpen(false)
              onDelete()
            }}
            className="block w-full cursor-pointer rounded-md border-0 bg-transparent px-2 py-1 text-left text-[0.8rem] text-error hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-40"
          >
            Delete
          </button>
        </div>
      )}
    </div>
  )
}

function ManageExperimentsPage() {
  const { setupId } = useParams<{ setupId: string }>()
  const deviceId = useMemo(() => (setupId ? deviceIdForSetup(setupId) : undefined), [setupId])
  const queryClient = useQueryClient()

  const experimentsQuery = useQuery({
    queryKey: ['experiments'],
    queryFn: fetchExperiments,
  })

  const proceduresQuery = useQuery({
    queryKey: ['procedures'],
    queryFn: fetchProcedures,
  })

  const procedureNameById = useMemo(() => {
    const map = new Map<string, string>()
    for (const procedure of proceduresQuery.data ?? []) {
      map.set(procedure.procedure_id, procedure.name)
    }
    return map
  }, [proceduresQuery.data])

  const activateMutation = useMutation({
    mutationFn: activateExperiment,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['experiments'] })
    },
  })

  const pauseMutation = useMutation({
    mutationFn: pauseExperiment,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['experiments'] })
    },
  })

  const stopMutation = useMutation({
    mutationFn: stopExperiment,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['experiments'] })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: deleteExperiment,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['experiments'] })
    },
  })

  function handleDelete(experimentId: string, name: string) {
    if (!window.confirm(`Delete experiment "${name}"? This can't be undone.`)) return
    deleteMutation.mutate(experimentId)
  }

  const experiments = useMemo(
    () => (experimentsQuery.data ?? []).filter((experiment) => experiment.experiment_json.device_id === deviceId),
    [experimentsQuery.data, deviceId],
  )

  return (
    <Page>
      {setupId && <BackLink to={`/setups/${setupId}`}>← Setup</BackLink>}
      <h1>Experiments</h1>
      {deviceId && <p className="text-[0.85rem] text-text-muted">Device: {deviceId}</p>}

      <section className="my-6">
        {experimentsQuery.isPending ? (
          <p>Loading experiments…</p>
        ) : experimentsQuery.isError ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-error">Couldn't load experiments. Check that the API server is running.</p>
            <button
              type="button"
              onClick={() => experimentsQuery.refetch()}
              className="cursor-pointer rounded-lg border border-border bg-surface px-[1.1rem] py-2 text-[0.9rem] text-text hover:bg-surface-muted"
            >
              Retry
            </button>
          </div>
        ) : experiments.length === 0 ? (
          <p className="text-text-muted">No experiments for this setup yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  {['NAME', 'STATUS', 'START', 'END', 'PROCEDURE', 'ACTIONS'].map((label) => (
                    <th key={label} className={HEADER_CLASS}>
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {experiments.map((experiment) => {
                  const { name, start_time, end_time } = experiment.experiment_json
                  return (
                    <tr key={experiment.experiment_id}>
                      <td className={CELL_CLASS}>{name}</td>
                      <td className={CELL_CLASS}>
                        <span
                          className={`rounded-full border px-2 py-[0.1rem] text-[0.72rem] font-semibold ${STATUS_CLASS[experiment.status]}`}
                        >
                          {experiment.status}
                        </span>
                      </td>
                      <td className={CELL_CLASS}>
                        <DateTimeCell value={start_time} />
                      </td>
                      <td className={CELL_CLASS}>
                        <DateTimeCell value={end_time} />
                      </td>
                      <td className={CELL_CLASS}>{procedureNameById.get(experiment.procedure_id) ?? experiment.procedure_id}</td>
                      <td className={CELL_CLASS}>
                        {(() => {
                          const isActivatingThis =
                            activateMutation.isPending && activateMutation.variables === experiment.experiment_id
                          const isPausingThis =
                            pauseMutation.isPending && pauseMutation.variables === experiment.experiment_id
                          const isStoppingThis =
                            stopMutation.isPending && stopMutation.variables === experiment.experiment_id
                          const isPaused = experiment.status === 'PAUSED'
                          const canPauseOrResume = experiment.status === 'ACTIVE' || isPaused
                          return (
                            <div className="flex flex-col gap-1">
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  onClick={() => activateMutation.mutate(experiment.experiment_id)}
                                  disabled={experiment.status !== 'INACTIVE' || isActivatingThis}
                                  className="cursor-pointer rounded-lg border border-online bg-online px-[0.9rem] py-[0.35rem] text-[0.8rem] text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  {isActivatingThis ? 'Starting…' : 'Run'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    isPaused
                                      ? activateMutation.mutate(experiment.experiment_id)
                                      : pauseMutation.mutate(experiment.experiment_id)
                                  }
                                  disabled={!canPauseOrResume || isPausingThis || isActivatingThis}
                                  className={`cursor-pointer rounded-lg px-[0.9rem] py-[0.35rem] text-[0.8rem] text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 ${
                                    isPaused ? 'border border-[#2563EB] bg-[#2563EB]' : 'border border-warning bg-warning'
                                  }`}
                                >
                                  {isPaused
                                    ? isActivatingThis
                                      ? 'Resuming…'
                                      : 'Resume'
                                    : isPausingThis
                                      ? 'Pausing…'
                                      : 'Pause'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => stopMutation.mutate(experiment.experiment_id)}
                                  disabled={experiment.status !== 'ACTIVE' || isStoppingThis}
                                  className="cursor-pointer rounded-lg border border-error bg-error px-[0.9rem] py-[0.35rem] text-[0.8rem] text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  {isStoppingThis ? 'Stopping…' : 'Stop'}
                                </button>
                                <ExperimentRowMenu
                                  canDelete={DELETABLE_STATUSES.includes(experiment.status)}
                                  onDelete={() => handleDelete(experiment.experiment_id, name)}
                                />
                              </div>
                              {activateMutation.isError && activateMutation.variables === experiment.experiment_id && (
                                <span className="text-[0.75rem] text-error">Failed to start — try again.</span>
                              )}
                              {pauseMutation.isError && pauseMutation.variables === experiment.experiment_id && (
                                <span className="text-[0.75rem] text-error">Failed to pause — try again.</span>
                              )}
                              {stopMutation.isError && stopMutation.variables === experiment.experiment_id && (
                                <span className="text-[0.75rem] text-error">Failed to stop — try again.</span>
                              )}
                              {deleteMutation.isError && deleteMutation.variables === experiment.experiment_id && (
                                <span className="text-[0.75rem] text-error">Failed to delete — try again.</span>
                              )}
                            </div>
                          )
                        })()}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </Page>
  )
}

export default ManageExperimentsPage
