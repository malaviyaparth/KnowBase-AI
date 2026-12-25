import api from './axios.js'

export type LoginRequest = {
  identifier: string
  password: string
}

export type LoginMembership = {
  organization_id: string
  name: string
  role: string
  department_id: string | null
}

export type LoginUser = {
  id: string
  username: string
  email: string
  full_name: string
  role: string | null
  organization_id: string | null
  department_id: string | null
}

export type LoginResponse = {
  access_token: string
  token_type: string
  expires_in: number
  user: LoginUser
  memberships: LoginMembership[]
}

export async function login(credentials: LoginRequest): Promise<LoginResponse> {
  const response = await api.post<LoginResponse>('/api/auth/login', credentials)
  return response.data
}
