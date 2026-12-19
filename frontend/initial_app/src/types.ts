export type DeviceStatus = 'online' | 'offline' | 'error'

export interface Setup {
  id: string
  name: string
  location: string
  description: string
  currentUser: string | null
  solarSimulatorStatus: DeviceStatus
  measurementBoardStatus: DeviceStatus
}

export interface SolarSimulatorReading {
  timestamp: string
  temperature: number
  setLightIntensity: number
  measuredLightIntensity: number
  voltage: number
  current: number
}

export interface TimeSeriesPoint {
  timestamp: string
  /** null means the sensor didn't report a reading at this timestamp. */
  value: number | null
}

export type TimeRangePresetKey =
  | '1m'
  | '5m'
  | '15m'
  | '1h'
  | '3h'
  | '6h'
  | '12h'
  | '24h'
  | 'custom'

export interface TimeRange {
  preset: TimeRangePresetKey
  from: Date
  to: Date
  label: string
}

// Draft-side (UI) shapes used while editing a procedure's blocks, whether that's
// happening inside the procedure editor or (read-only) a preview elsewhere.
export interface ExperimentAction {
  id: string
  setIntensityPercent: number
  durationHours: number
}

export type BlockRepeatMode = 'once' | 'repeat'

export interface ExperimentBlock {
  id: string
  repeatMode: BlockRepeatMode
  repeatCount: number
  actions: ExperimentAction[]
}

// Wire shapes for a procedure's blocks -- mirrors the backend's
// ExperimentAction/ExperimentBlock pydantic schemas.
export interface ProcedureActionPayload {
  set_intensity_percent: number
  duration_hours: number
}

export interface ProcedureBlockPayload {
  repeat: number
  actions: ProcedureActionPayload[]
}

export interface ProcedureJson {
  blocks: ProcedureBlockPayload[]
}

export interface ProcedureDraft {
  name: string
  description: string
  blocks: ExperimentBlock[]
}

export interface ProcedurePayload {
  name: string
  description: string | null
  blocks: ProcedureBlockPayload[]
}

// Mirrors the backend's ProcedureOut schema.
export interface Procedure {
  procedure_id: string
  name: string
  description: string | null
  procedure_json: ProcedureJson
  created_at: string
}

export interface ExperimentCreatePayload {
  name: string
  device_id: string
  start_time: string
  procedure_id: string
}

// The slimmed experiment_json: now just the instance-specific fields, since the
// procedure's blocks live in Experiment.procedure_json instead.
export interface ExperimentJson {
  name: string
  device_id: string
  start_time: string
  end_time: string
}

export type ExperimentStatus =
  | 'ACTIVE'
  | 'PAUSED'
  | 'INACTIVE'
  | 'STOPPING'
  | 'STOPPED'
  | 'COMPLETING'
  | 'COMPLETED'

// Mirrors the backend's ExperimentOut schema.
export interface Experiment {
  experiment_id: string
  experiment_json: ExperimentJson
  procedure_id: string
  // Frozen snapshot of the procedure's blocks as they were when this experiment
  // was created -- editing the procedure afterwards never changes this.
  procedure_json: ProcedureJson
  status: ExperimentStatus
  needs_admin: boolean
  failure_reason: string | null
  created_at: string
}
