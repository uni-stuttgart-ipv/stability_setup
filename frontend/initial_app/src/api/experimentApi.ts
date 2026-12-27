import apiClient from './client'
import type { Experiment, ExperimentCreatePayload } from '../types'

export async function createExperiment(payload: ExperimentCreatePayload): Promise<Experiment> {
  const response = await apiClient.post<Experiment>('/api/v1/experiments', payload)
  return response.data
}

export async function fetchExperiments(): Promise<Experiment[]> {
  const response = await apiClient.get<Experiment[]>('/api/v1/experiments')
  return response.data
}

export async function activateExperiment(experimentId: string): Promise<Experiment> {
  const response = await apiClient.post<Experiment>(`/api/v1/experiments/${experimentId}/activate`)
  return response.data
}

export async function pauseExperiment(experimentId: string): Promise<Experiment> {
  const response = await apiClient.post<Experiment>(`/api/v1/experiments/${experimentId}/pause`)
  return response.data
}

export async function stopExperiment(experimentId: string): Promise<Experiment> {
  const response = await apiClient.post<Experiment>(`/api/v1/experiments/${experimentId}/stop`)
  return response.data
}

export async function deleteExperiment(experimentId: string): Promise<void> {
  await apiClient.delete(`/api/v1/experiments/${experimentId}`)
}
