import { useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { fetchSetupById } from '../api/mockApi'
import { fetchLatestInfluxValues, mapValuesToReading, type LiveReading } from '../api/influxApi'
import { fetchIntensityHistory, fetchTemperatureHistory } from '../api/measurementsApi'
import TimeSeriesChart from '../components/charts/TimeSeriesChart'
import TimeRangeSelect from '../components/controls/TimeRangeSelect'
import ParametersTable from '../components/tables/ParametersTable'
import BackLink from '../components/layout/BackLink'
import Page from '../components/layout/Page'
import { useSolarSimulatorStream } from '../hooks/useSolarSimulatorStream'
import type { Setup, TimeRange } from '../types'
import { deviceIdForSetup } from '../utils/device'
import { DEFAULT_TIME_RANGE_PRESET, resolvePresetRange } from '../utils/timeRange'
import { keepPreviousData, useQuery } from '@tanstack/react-query'

function SolarSimulatorPage() {
  const { setupId } = useParams<{ setupId: string }>()
  const [setup, setSetup] = useState<Setup | null>(null)
  const [liveReading, setLiveReading] = useState<LiveReading | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [temperatureRange, setTemperatureRange] = useState<TimeRange>(() =>
    resolvePresetRange(DEFAULT_TIME_RANGE_PRESET),
  )
  const [intensityRange, setIntensityRange] = useState<TimeRange>(() =>
    resolvePresetRange(DEFAULT_TIME_RANGE_PRESET),
  )

  const deviceId = useMemo(() => (setupId ? deviceIdForSetup(setupId) : undefined), [setupId])

  const temperatureHistoryQuery = useQuery({
    queryKey: ['temperatureHistory', deviceId, temperatureRange.from.getTime(), temperatureRange.to.getTime()],
    queryFn: () => fetchTemperatureHistory(deviceId!, temperatureRange.from, temperatureRange.to),
    enabled: Boolean(deviceId),
    placeholderData: keepPreviousData,
  })

  const intensityHistoryQuery = useQuery({
    queryKey: ['intensityHistory', deviceId, intensityRange.from.getTime(), intensityRange.to.getTime()],
    queryFn: () => fetchIntensityHistory(deviceId!, intensityRange.from, intensityRange.to),
    enabled: Boolean(deviceId),
    placeholderData: keepPreviousData,
  })

  useEffect(() => {
    if (!setupId || !deviceId) return
    let cancelled = false
    Promise.all([fetchSetupById(setupId), fetchLatestInfluxValues(deviceId)])
      .then(([setupData, values]) => {
        if (cancelled) return
        setSetup(setupData ?? null)
        setLiveReading(mapValuesToReading(values))
        setLoading(false)
      })
      .catch((error) => {
        if (cancelled) return
        console.error('Failed to load solar simulator data:', error)
        setLoadError(true)
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [setupId, deviceId])

  useSolarSimulatorStream(deviceId, setLiveReading)

  if (loading) {
    return (
      <Page>
        <p>Loading solar simulator…</p>
      </Page>
    )
  }

  if (loadError) {
    return (
      <Page>
        {setupId && <BackLink to={`/setups/${setupId}`}>← Setup</BackLink>}
        <p className="text-error">
          Couldn't reach the backend. Check that the API server is running and reachable from this device, then
          reload the page.
        </p>
      </Page>
    )
  }

  const tableReading = {
    temperature: liveReading?.temperature,
    setLightIntensity: liveReading?.setLightIntensity,
    measuredLightIntensity: liveReading?.measuredLightIntensity,
    voltage: liveReading?.voltage,
    current: liveReading?.current,
  }

  return (
    <Page>
      {setupId && <BackLink to={`/setups/${setupId}`}>← {setup?.name ?? 'Setup'}</BackLink>}
      <h1>Solar Simulator</h1>

      <section className="my-6">
        <h3>Latest Values</h3>
        <ParametersTable reading={tableReading} />
      </section>

      <section className="my-6">
        <div className="flex flex-wrap gap-6">
          <div className="min-w-[280px] flex-[1_1_320px]">
            <div className="mb-3 flex">
              <TimeRangeSelect value={temperatureRange} onChange={setTemperatureRange} />
            </div>
            <TimeSeriesChart
              title="Temperature vs Time"
              unit="°C"
              data={temperatureHistoryQuery.data ?? []}
              isLoading={temperatureHistoryQuery.isPending}
              isFetching={temperatureHistoryQuery.isFetching && !temperatureHistoryQuery.isPending}
              isError={temperatureHistoryQuery.isError}
              onRetry={() => temperatureHistoryQuery.refetch()}
            />
          </div>
          <div className="min-w-[280px] flex-[1_1_320px]">
            <div className="mb-3 flex">
              <TimeRangeSelect value={intensityRange} onChange={setIntensityRange} />
            </div>
            <TimeSeriesChart
              title="Light Intensity vs Time"
              unit="W/m²"
              data={intensityHistoryQuery.data ?? []}
              isLoading={intensityHistoryQuery.isPending}
              isFetching={intensityHistoryQuery.isFetching && !intensityHistoryQuery.isPending}
              isError={intensityHistoryQuery.isError}
              onRetry={() => intensityHistoryQuery.refetch()}
            />
          </div>
        </div>
      </section>
    </Page>
  )
}

export default SolarSimulatorPage
