import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { deleteProcedure, fetchProcedures } from '../api/procedureApi'
import BackLink from '../components/layout/BackLink'
import Page from '../components/layout/Page'
import CreateProcedureModal from '../components/procedure/CreateProcedureModal'
import type { Procedure } from '../types'
import { totalPayloadDurationHours } from '../utils/experiment'

const HEADER_CLASS =
  'whitespace-nowrap border border-border bg-surface-muted px-[0.9rem] py-[0.6rem] text-left text-[0.72rem] font-semibold tracking-[0.03em] text-text-muted'
const CELL_CLASS = 'border border-border px-[0.9rem] py-[0.6rem] text-left text-[0.85rem]'

function parseBackendDate(value: string): Date {
  return new Date(/[zZ]|[+-]\d{2}:\d{2}$/.test(value) ? value : `${value}Z`)
}

function formatDate(value: string): string {
  const date = parseBackendDate(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

const RELATIVE_UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 365 * 24 * 60 * 60],
  ['month', 30 * 24 * 60 * 60],
  ['week', 7 * 24 * 60 * 60],
  ['day', 24 * 60 * 60],
  ['hour', 60 * 60],
  ['minute', 60],
]

const relativeTimeFormat = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })

function formatRelativeTime(date: Date): string {
  const diffSeconds = (date.getTime() - Date.now()) / 1000
  if (Math.abs(diffSeconds) < 60) return 'just now'

  for (const [unit, secondsInUnit] of RELATIVE_UNITS) {
    if (Math.abs(diffSeconds) >= secondsInUnit) {
      return relativeTimeFormat.format(Math.round(diffSeconds / secondsInUnit), unit)
    }
  }
  return relativeTimeFormat.format(Math.round(diffSeconds / 60), 'minute')
}

function RelativeTime({ value }: { value: string }) {
  const date = parseBackendDate(value)
  if (Number.isNaN(date.getTime())) return <>{value}</>

  return (
    <div className="group relative inline-block">
      <span tabIndex={0} className="cursor-default outline-none">
        {formatRelativeTime(date)}
      </span>
      <div
        role="tooltip"
        className="pointer-events-none absolute left-0 top-full z-20 mt-1 w-max rounded-lg border border-border bg-surface px-3 py-2 text-[0.8rem] text-text opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
      >
        {formatDate(value)}
      </div>
    </div>
  )
}

function DescriptionCell({ text }: { text: string | null }) {
  if (!text) return <span className="text-text-muted">—</span>

  return (
    <div className="group relative">
      <p tabIndex={0} className="line-clamp-2 cursor-default text-text-muted outline-none">
        {text}
      </p>
      <div
        role="tooltip"
        className="pointer-events-none absolute left-0 top-full z-20 mt-1 w-max max-w-xs rounded-lg border border-border bg-surface px-3 py-2 text-[0.8rem] text-text opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
      >
        {text}
      </div>
    </div>
  )
}

function ProceduresPage() {
  const queryClient = useQueryClient()
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [editingProcedure, setEditingProcedure] = useState<Procedure | null>(null)
  const [viewingProcedure, setViewingProcedure] = useState<Procedure | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const proceduresQuery = useQuery({
    queryKey: ['procedures'],
    queryFn: fetchProcedures,
  })

  const deleteMutation = useMutation({
    mutationFn: deleteProcedure,
    onSuccess: () => {
      setDeleteError(null)
      queryClient.invalidateQueries({ queryKey: ['procedures'] })
    },
    onError: (error: unknown) => {
      const detail =
        (error as { response?: { data?: { detail?: string } } })?.response?.data?.detail ??
        "Couldn't delete the procedure."
      setDeleteError(detail)
    },
  })

  function handleDelete(procedure: Procedure) {
    if (!window.confirm(`Delete procedure "${procedure.name}"? This can't be undone.`)) return
    deleteMutation.mutate(procedure.procedure_id)
  }

  function refetchProcedures() {
    queryClient.invalidateQueries({ queryKey: ['procedures'] })
  }

  const procedures = proceduresQuery.data ?? []

  return (
    <Page>
      <BackLink to="/">← All setups</BackLink>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1>Procedures</h1>
        <button
          type="button"
          onClick={() => setIsCreateOpen(true)}
          className="cursor-pointer rounded-lg border border-border bg-accent px-[1.1rem] py-2 text-[0.9rem] text-white hover:opacity-90"
        >
          Create Procedure
        </button>
      </div>
      <p className="-mt-2 text-text-muted">
        Reusable illumination protocols. Create one here, then pick it when creating an experiment on a setup.
      </p>

      {deleteError && <p className="text-[0.85rem] text-error">{deleteError}</p>}

      <section className="my-6">
        {proceduresQuery.isPending ? (
          <p>Loading procedures…</p>
        ) : proceduresQuery.isError ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-error">Couldn't load procedures. Check that the API server is running.</p>
            <button
              type="button"
              onClick={() => proceduresQuery.refetch()}
              className="cursor-pointer rounded-lg border border-border bg-surface px-[1.1rem] py-2 text-[0.9rem] text-text hover:bg-surface-muted"
            >
              Retry
            </button>
          </div>
        ) : procedures.length === 0 ? (
          <p className="text-text-muted">No procedures yet. Create one to get started.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  {['NAME', 'DESCRIPTION', 'DURATION', 'CREATED', 'ACTIONS'].map((label) => (
                    <th key={label} className={HEADER_CLASS}>
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {procedures.map((procedure) => {
                  const isDeletingThis = deleteMutation.isPending && deleteMutation.variables === procedure.procedure_id
                  const durationHours = totalPayloadDurationHours(procedure.procedure_json.blocks)
                  return (
                    <tr key={procedure.procedure_id}>
                      <td className={CELL_CLASS}>{procedure.name}</td>
                      <td className={`${CELL_CLASS} max-w-[260px] text-text-muted`}>
                        <DescriptionCell text={procedure.description} />
                      </td>
                      <td className={CELL_CLASS}>{durationHours.toFixed(2)}h</td>
                      <td className={CELL_CLASS}>
                        <RelativeTime value={procedure.created_at} />
                      </td>
                      <td className={CELL_CLASS}>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => setViewingProcedure(procedure)}
                            className="cursor-pointer rounded-lg border border-border bg-surface px-[0.9rem] py-[0.35rem] text-[0.8rem] text-text hover:bg-surface-muted"
                          >
                            View
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingProcedure(procedure)}
                            className="cursor-pointer rounded-lg border border-[#2563EB] bg-[#2563EB] px-[0.9rem] py-[0.35rem] text-[0.8rem] text-white hover:opacity-90"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(procedure)}
                            disabled={isDeletingThis}
                            className="cursor-pointer rounded-lg border border-error bg-error px-[0.9rem] py-[0.35rem] text-[0.8rem] text-white disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            {isDeletingThis ? 'Deleting…' : 'Delete'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {isCreateOpen && (
        <CreateProcedureModal onClose={() => setIsCreateOpen(false)} onSaved={refetchProcedures} />
      )}
      {editingProcedure && (
        <CreateProcedureModal
          procedure={editingProcedure}
          onClose={() => setEditingProcedure(null)}
          onSaved={refetchProcedures}
        />
      )}
      {viewingProcedure && (
        <CreateProcedureModal
          procedure={viewingProcedure}
          readOnly
          onClose={() => setViewingProcedure(null)}
          onSaved={refetchProcedures}
        />
      )}
    </Page>
  )
}

export default ProceduresPage
