import type { ExperimentAction, ExperimentBlock, ProcedureBlockPayload, ProcedureDraft, ProcedurePayload } from '../types'

// The backend stores start_time/end_time as whatever the client sent -- always a
// UTC "Z"-suffixed ISO string from this app -- so a plain `new Date(...)` is enough.
// This guards the rare case of a naive (no-offset) string slipping through.
function parseExperimentDate(value: string): Date {
  return new Date(/[zZ]|[+-]\d{2}:\d{2}$/.test(value) ? value : `${value}Z`)
}

export interface ExperimentStep {
  intensityPercent: number
  durationHours: number
}

// Mirrors the backend's compile_schedule(): each block's actions run back-to-back,
// repeated `repeat` times, and blocks themselves run back-to-back in order.
export function flattenPayloadSteps(blocks: ProcedureBlockPayload[]): ExperimentStep[] {
  const steps: ExperimentStep[] = []
  for (const block of blocks) {
    const repeat = Math.max(1, block.repeat || 1)
    for (let cycle = 0; cycle < repeat; cycle += 1) {
      for (const action of block.actions) {
        steps.push({ intensityPercent: action.set_intensity_percent, durationHours: action.duration_hours })
      }
    }
  }
  return steps
}

export interface ExperimentProgress {
  stepNumber: number
  totalSteps: number
  currentIntensityPercent: number
  progressPercent: number
  elapsedHours: number
  remainingHours: number
}

export function computeExperimentProgress(steps: ExperimentStep[], startTime: string, now: Date): ExperimentProgress {
  const start = parseExperimentDate(startTime)
  const elapsedHours = Math.max(0, (now.getTime() - start.getTime()) / 3_600_000)
  const totalHours = steps.reduce((sum, step) => sum + step.durationHours, 0)

  let cursorHours = 0
  let stepIndex = 0
  for (let i = 0; i < steps.length; i += 1) {
    const stepEndHours = cursorHours + steps[i].durationHours
    if (elapsedHours < stepEndHours || i === steps.length - 1) {
      stepIndex = i
      break
    }
    cursorHours = stepEndHours
  }

  return {
    stepNumber: steps.length > 0 ? stepIndex + 1 : 0,
    totalSteps: steps.length,
    currentIntensityPercent: steps[stepIndex]?.intensityPercent ?? 0,
    progressPercent: totalHours > 0 ? Math.min(100, (elapsedHours / totalHours) * 100) : 0,
    elapsedHours,
    remainingHours: Math.max(0, totalHours - elapsedHours),
  }
}

export function formatHoursAsClock(hours: number): string {
  const totalSeconds = Math.max(0, Math.round(hours * 3600))
  const h = Math.floor(totalSeconds / 3600)
  const m = Math.floor((totalSeconds % 3600) / 60)
  const s = totalSeconds % 60
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':')
}

function createId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `id-${Math.random().toString(36).slice(2)}`
}

export function createAction(
  overrides: Partial<Pick<ExperimentAction, 'setIntensityPercent' | 'durationHours'>> = {},
): ExperimentAction {
  return {
    id: createId(),
    setIntensityPercent: overrides.setIntensityPercent ?? 50,
    durationHours: overrides.durationHours ?? 12,
  }
}

export function createBlock(): ExperimentBlock {
  return {
    id: createId(),
    repeatMode: 'once',
    repeatCount: 1,
    actions: [createAction()],
  }
}

export function duplicateBlock(block: ExperimentBlock): ExperimentBlock {
  return {
    ...block,
    id: createId(),
    actions: block.actions.map((action) => ({ ...action, id: createId() })),
  }
}

export function blockCycleDurationHours(block: ExperimentBlock): number {
  return block.actions.reduce((sum, action) => sum + (action.durationHours || 0), 0)
}

export function blockEffectiveDurationHours(block: ExperimentBlock): number {
  const cycles = block.repeatMode === 'repeat' ? Math.max(1, block.repeatCount) : 1
  return blockCycleDurationHours(block) * cycles
}

// Mirrors the backend's compile_schedule(): blocks run back-to-back in order, so the
// procedure's total span is just the sum of each block's effective duration.
export function totalExperimentDurationHours(blocks: ExperimentBlock[]): number {
  return blocks.reduce((sum, block) => sum + blockEffectiveDurationHours(block), 0)
}

// Same total, but starting from the wire shape (a procedure's or an experiment's
// frozen procedure_json.blocks) instead of the editor's draft shape.
export function totalPayloadDurationHours(blocks: ProcedureBlockPayload[]): number {
  return flattenPayloadSteps(blocks).reduce((sum, step) => sum + step.durationHours, 0)
}

export function buildProcedurePayload(draft: ProcedureDraft): ProcedurePayload {
  return {
    name: draft.name.trim(),
    description: draft.description.trim() || null,
    blocks: draft.blocks.map((block) => ({
      repeat: block.repeatMode === 'repeat' ? Math.max(1, block.repeatCount) : 1,
      actions: block.actions.map((action) => ({
        set_intensity_percent: action.setIntensityPercent,
        duration_hours: action.durationHours,
      })),
    })),
  }
}

// The reverse of buildProcedurePayload's block mapping -- turns a procedure's wire
// shape back into editable draft blocks, e.g. to prefill the editor or to drive a
// read-only ExperimentTimelinePreview from an existing procedure.
export function payloadBlocksToEditorBlocks(blocks: ProcedureBlockPayload[]): ExperimentBlock[] {
  return blocks.map((block) => {
    const repeat = Math.max(1, block.repeat || 1)
    return {
      id: createId(),
      repeatMode: repeat > 1 ? 'repeat' : 'once',
      repeatCount: repeat,
      actions: block.actions.map((action) => ({
        id: createId(),
        setIntensityPercent: action.set_intensity_percent,
        durationHours: action.duration_hours,
      })),
    }
  })
}
