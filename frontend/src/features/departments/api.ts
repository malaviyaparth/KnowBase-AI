import api from '../../api/axios.js'

export type Department = {
  id: string
  organization_id: string
  name: string
  description: string | null
  is_active: boolean
  created_at: string
  updated_at: string
}

export type DepartmentListResponse = {
  items: Department[]
  total: number
  page: number
  page_size: number
}

export type DepartmentListParams = {
  page: number
  page_size: number
  search?: string
  is_active?: boolean
}

export type DepartmentPayload = {
  name: string
  description: string | null
}

function authConfig(accessToken: string, signal?: AbortSignal) {
  return { headers: { Authorization: `Bearer ${accessToken}` }, signal }
}

export async function listDepartments(
  accessToken: string,
  params: DepartmentListParams,
  signal?: AbortSignal,
): Promise<DepartmentListResponse> {
  const response = await api.get<DepartmentListResponse>('/api/departments', {
    ...authConfig(accessToken, signal),
    params,
  })
  return response.data
}

export async function getDepartment(
  accessToken: string,
  departmentId: string,
  signal?: AbortSignal,
): Promise<Department> {
  const response = await api.get<Department>(`/api/departments/${departmentId}`, authConfig(accessToken, signal))
  return response.data
}

export async function createDepartment(accessToken: string, payload: DepartmentPayload): Promise<Department> {
  const response = await api.post<Department>('/api/departments', payload, authConfig(accessToken))
  return response.data
}

export async function updateDepartment(
  accessToken: string,
  departmentId: string,
  payload: DepartmentPayload,
): Promise<Department> {
  const response = await api.patch<Department>(`/api/departments/${departmentId}`, payload, authConfig(accessToken))
  return response.data
}

export async function setDepartmentStatus(
  accessToken: string,
  departmentId: string,
  isActive: boolean,
): Promise<Department> {
  const response = await api.patch<Department>(
    `/api/departments/${departmentId}/status`,
    { is_active: isActive },
    authConfig(accessToken),
  )
  return response.data
}