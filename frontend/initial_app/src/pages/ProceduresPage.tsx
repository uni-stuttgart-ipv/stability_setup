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

function ProceduresPage() {
  const queryClient = useQueryClient()
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [editingProcedure, setEditingProcedure] = useState<Procedure | null>(null)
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
                  {['NAME', 'DESCRIPTION', 'BLOCKS', 'DURATION', 'CREATED', 'ACTIONS'].map((label) => (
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
                      <td className={`${CELL_CLASS} max-w-[260px] text-text-muted`}>{procedure.description ?? '—'}</td>
                      <td className={CELL_CLASS}>{procedure.procedure_json.blocks.length}</td>
                      <td className={CELL_CLASS}>{durationHours.toFixed(2)}h</td>
                      <td className={CELL_CLASS}>{formatDate(procedure.created_at)}</td>
                      <td className={CELL_CLASS}>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingProcedure(procedure)}
                            className="cursor-pointer rounded-lg border border-border bg-surface px-[0.9rem] py-[0.35rem] text-[0.8rem] text-text hover:bg-surface-muted"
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
    </Page>
  )
}

export default ProceduresPage
