import apiClient from './client'
import type { Procedure, ProcedurePayload } from '../types'

export async function createProcedure(payload: ProcedurePayload): Promise<Procedure> {
  const response = await apiClient.post<Procedure>('/api/v1/procedures', payload)
  return response.data
}

export async function fetchProcedures(): Promise<Procedure[]> {
  const response = await apiClient.get<Procedure[]>('/api/v1/procedures')
  return response.data
}

export async function updateProcedure(procedureId: string, payload: ProcedurePayload): Promise<Procedure> {
  const response = await apiClient.patch<Procedure>(`/api/v1/procedures/${procedureId}`, payload)
  return response.data
}

export async function deleteProcedure(procedureId: string): Promise<void> {
  await apiClient.delete(`/api/v1/procedures/${procedureId}`)
}
