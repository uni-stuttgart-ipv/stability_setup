import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { fetchSetupById } from '../api/mockApi'
import { fetchLatestInfluxValues } from '../api/influxApi'
import { fetchExperiments } from '../api/experimentApi'
import { setIntensitySolar, type IntensityRequest } from '../api/solarSimulatorApi'
import BackLink from '../components/layout/BackLink'
import Page from '../components/layout/Page'
import IntensitySlider from '../components/controls/IntensitySlider'
import CreateExperimentModal from '../components/experiment/CreateExperimentModal'
import RunningExperimentCard from '../components/experiment/RunningExperimentCard'
import type { DeviceStatus, Setup } from '../types'
import { deviceIdForSetup } from '../utils/device'
import { statusDotClass } from '../utils/statusColors'

type ApplyStatus = 'idle' | 'applying' | 'applied' | 'failed'

// An experiment in any of these statuses has (or is still relinquishing) control of
// the hardware, so manual intensity control stays disabled and the running card shows.
const RUNNING_STATUSES = new Set(['ACTIVE', 'COMPLETING', 'STOPPING'])

function StatusBadge({ label, status }: { label: string; status: DeviceStatus }) {
  return (
    <div className="flex items-center gap-2 text-[0.9rem]">
      <span className={`h-[10px] w-[10px] shrink-0 rounded-full ${statusDotClass(status)}`} />
      <span>
        {label}: <strong>{status}</strong>
      </span>
    </div>
  )
}

function SetupPage() {
  const { setupId } = useParams<{ setupId: string }>()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [setup, setSetup] = useState<Setup | null>(null)
  const [loading, setLoading] = useState(true)
  const [pendingIntensity, setPendingIntensity] = useState(0)
  const [appliedIntensity, setAppliedIntensity] = useState(0)
  const [applyStatus, setApplyStatus] = useState<ApplyStatus>('idle')
  const [isExperimentModalOpen, setIsExperimentModalOpen] = useState(false)

  const deviceId = useMemo(() => (setupId ? deviceIdForSetup(setupId) : undefined), [setupId])

  useEffect(() => {
    if (!setupId) return
    let cancelled = false
    setLoading(true)
    fetchSetupById(setupId).then((data) => {
      if (!cancelled) {
        setSetup(data ?? null)
        setLoading(false)
      }
    })
    return () => {
      cancelled = true
    }
  }, [setupId])

  useEffect(() => {
    if (!deviceId) return
    let cancelled = false
    fetchLatestInfluxValues(deviceId).then((values) => {
      if (cancelled) return
      const initialIntensity = values.set_light_intensity ?? 0
      setPendingIntensity(initialIntensity)
      setAppliedIntensity(initialIntensity)
    })
    return () => {
      cancelled = true
    }
  }, [deviceId])

  const experimentsQuery = useQuery({
    queryKey: ['experiments'],
    queryFn: fetchExperiments,
  })

  const activeExperiment = useMemo(
    () =>
      (experimentsQuery.data ?? []).find(
        (experiment) => experiment.experiment_json.device_id === deviceId && RUNNING_STATUSES.has(experiment.status),
      ),
    [experimentsQuery.data, deviceId],
  )

  const mutation = useMutation({
    mutationFn: (intensityRequest: IntensityRequest) => setIntensitySolar(deviceId!, intensityRequest),
  })

  function handleApplyIntensity() {
    if (!deviceId) return
    const target = pendingIntensity
    setApplyStatus('applying')
    mutation.mutate(
      { ch0: target, ch1: target },
      {
        onSuccess: () => {
          setAppliedIntensity(target)
          setApplyStatus('applied')
        },
        onError: () => {
          setPendingIntensity(appliedIntensity)
          setApplyStatus('failed')
        },
      },
    )
  }

  if (loading) {
    return (
      <Page>
        <p>Loading setup…</p>
      </Page>
    )
  }

  if (!setup) {
    return (
      <Page>
        <p>Setup not found.</p>
        <BackLink to="/">Back to all setups</BackLink>
      </Page>
    )
  }

  return (
    <Page>
      <BackLink to="/">← All setups</BackLink>
      <h1>{setup.name}</h1>
      <p className="-mt-2 text-text-muted">ID: {setup.id}</p>

      <div className="my-4 flex flex-wrap gap-6">
        <StatusBadge label="Solar Simulator" status={setup.solarSimulatorStatus} />
        <StatusBadge label="Measurement Board" status={setup.measurementBoardStatus} />
      </div>

      <div className="mb-6 rounded-[10px] border border-border bg-surface px-5 py-4">
        <h3 className="mt-0">General Info</h3>
        <p>{setup.description}</p>
        <p>Location: {setup.location}</p>
        <p>Current user: {setup.currentUser ?? 'None'}</p>
      </div>

      <section className="my-6 flex flex-wrap gap-16">
        <div className="min-w-[280px] flex-[2_1_380px]">
          <h3 className="m-0">Solar Simulator Control</h3>

          {activeExperiment ? (
            <RunningExperimentCard experiment={activeExperiment} currentUser={setup.currentUser} />
          ) : (
            <div className="mt-4">
              <IntensitySlider
                value={pendingIntensity}
                onChange={setPendingIntensity}
                disabled={!deviceId}
                trailing={
                  <button
                    type="button"
                    onClick={handleApplyIntensity}
                    disabled={!deviceId || mutation.isPending}
                    className="cursor-pointer whitespace-nowrap rounded-lg border border-border bg-accent px-[1.1rem] py-2 text-[0.9rem] text-white disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    Set Intensity
                  </button>
                }
              />
              <p className={`mt-2 min-h-[1.2em] text-[0.8rem] ${applyStatus === 'failed' ? 'text-error' : 'text-text-muted'}`}>
                {applyStatus === 'applying'
                  ? 'Applying…'
                  : applyStatus === 'failed'
                    ? 'Failed to apply'
                    : `Current set intensity: ${appliedIntensity}%`}
              </p>
            </div>
          )}
        </div>

        <div className="w-[130px] flex-none">
          <h3 className="m-0">Experiments</h3>
          <div className="mt-4 flex flex-col gap-3">
            <button
              type="button"
              onClick={() => setIsExperimentModalOpen(true)}
              disabled={!deviceId}
              className="flex h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg border border-border bg-accent px-[1.1rem] text-[0.9rem] leading-none text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
            >
              Create
            </button>
            <Link
              to={`/setups/${setup.id}/solar-simulator/experiments`}
              className="flex h-10 items-center justify-center whitespace-nowrap rounded-lg border border-border bg-accent px-[1.1rem] text-center text-[0.9rem] leading-none text-white no-underline hover:opacity-90"
            >
              Manage
            </Link>
          </div>
        </div>
      </section>

      <div className="flex gap-4">
        <button
          type="button"
          onClick={() => navigate(`/setups/${setup.id}/solar-simulator`)}
          className="cursor-pointer rounded-lg border border-border bg-accent px-[1.2rem] py-[0.6rem] text-[0.95rem] text-white hover:opacity-90"
        >
          Solar Simulator
        </button>
        <button
          type="button"
          onClick={() => navigate(`/setups/${setup.id}/measurement`)}
          className="cursor-pointer rounded-lg border border-border bg-accent px-[1.2rem] py-[0.6rem] text-[0.95rem] text-white hover:opacity-90"
        >
          Measurement
        </button>
      </div>

      {isExperimentModalOpen && deviceId && (
        <CreateExperimentModal
          deviceId={deviceId}
          deviceLabel={`${setup.name} - ${deviceId}`}
          onClose={() => setIsExperimentModalOpen(false)}
          onCreated={() => queryClient.invalidateQueries({ queryKey: ['experiments'] })}
        />
      )}
    </Page>
  )
}

export default SetupPage
