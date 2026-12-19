import { useEffect, useState } from 'react'
import type { Experiment } from '../../types'
import { computeExperimentProgress, flattenPayloadSteps, formatHoursAsClock } from '../../utils/experiment'

interface RunningExperimentCardProps {
  experiment: Experiment
  currentUser?: string | null
}

function StatusPill({ hasStarted }: { hasStarted: boolean }) {
  const colorClass = hasStarted ? 'border-online text-online' : 'border-offline text-offline'
  const dotClass = hasStarted ? 'bg-online' : 'bg-offline'
  return (
    <span className={`flex items-center gap-[0.4rem] rounded-full border px-3 py-1 text-[0.75rem] font-semibold ${colorClass}`}>
      <span className={`h-[7px] w-[7px] rounded-full ${dotClass}`} />
      {hasStarted ? 'Experiment running' : 'Experiment scheduled'}
    </span>
  )
}

function RunningExperimentCard({ experiment, currentUser }: RunningExperimentCardProps) {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const interval = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(interval)
  }, [])

  const { name, start_time: startTime } = experiment.experiment_json
  const steps = flattenPayloadSteps(experiment.procedure_json.blocks)
  const progress = computeExperimentProgress(steps, startTime, now)
  const startedAt = new Date(/[zZ]|[+-]\d{2}:\d{2}$/.test(startTime) ? startTime : `${startTime}Z`)
  const hasStarted = now >= startedAt
  const hoursUntilStart = Math.max(0, (startedAt.getTime() - now.getTime()) / 3_600_000)

  return (
    <div className="mt-4 rounded-[10px] border border-border bg-surface px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="m-0 text-[0.72rem] font-semibold tracking-[0.05em] text-text-muted">CURRENT EXPERIMENT</p>
        <StatusPill hasStarted={hasStarted} />
      </div>
      <p className="mb-1 mt-1 text-[1.05rem] font-semibold text-text">{name}</p>
      <p className="m-0 text-[0.8rem] text-text-muted">
        {hasStarted ? 'Started' : 'Scheduled for'}{' '}
        {startedAt.toLocaleString([], { hour: '2-digit', minute: '2-digit', month: 'short', day: 'numeric' })}
        {currentUser ? ` by ${currentUser}` : ''}
      </p>

      {hasStarted ? (
        <>
          <div className="mt-4 flex items-center justify-between text-[0.85rem]">
            <span>
              Step {progress.stepNumber} of {progress.totalSteps} · {progress.currentIntensityPercent}% intensity
            </span>
            <span className="text-text-muted">{Math.round(progress.progressPercent)}%</span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-surface-muted">
            <div
              className="h-full rounded-full bg-accent transition-[width]"
              style={{ width: `${progress.progressPercent}%` }}
            />
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-between text-[0.8rem] text-text-muted">
            <span>Elapsed {formatHoursAsClock(progress.elapsedHours)}</span>
            <span>Remaining ~{formatHoursAsClock(progress.remainingHours)}</span>
          </div>
        </>
      ) : (
        <p className="mt-4 text-[0.85rem] text-text-muted">Starts in ~{formatHoursAsClock(hoursUntilStart)}</p>
      )}

      <p className="mb-0 mt-3 text-[0.8rem] text-text-muted">
        Manual intensity control is disabled while an experiment is {hasStarted ? 'running' : 'scheduled'}.
      </p>
    </div>
  )
}

export default RunningExperimentCard
