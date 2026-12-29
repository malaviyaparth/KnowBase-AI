import api from './axios.js'
import { withCookieLock } from './session.js'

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

export type CurrentUserResponse = LoginUser

export async function getCurrentUser(accessToken: string): Promise<CurrentUserResponse> {
  const response = await api.get<CurrentUserResponse>('/api/auth/me', {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  return response.data
}

export type UpdateProfileRequest = {
  full_name: string
}

export async function updateProfile(
  payload: UpdateProfileRequest,
  accessToken: string,
): Promise<CurrentUserResponse> {
  const response = await api.patch<CurrentUserResponse>('/api/auth/me', payload, {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  return response.data
}

export type ChangePasswordRequest = {
  current_password: string
  new_password: string
}

export type ChangePasswordResponse = {
  detail: string
}

export async function changePassword(
  payload: ChangePasswordRequest,
  accessToken: string,
): Promise<ChangePasswordResponse> {
  const response = await api.post<ChangePasswordResponse>('/api/auth/change-password', payload, {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  return response.data
}

export async function login(credentials: LoginRequest): Promise<LoginResponse> {
  const response = await withCookieLock(() => api.post<LoginResponse>('/api/auth/login', credentials, { timeout: 15000 }))
  return response.data
}

export type SelectOrganizationResponse = {
  access_token: string
  token_type: string
  expires_in: number
  membership: LoginMembership
}

export async function selectOrganization(
  organizationId: string,
  accessToken: string,
): Promise<SelectOrganizationResponse> {
  const response = await api.post<SelectOrganizationResponse>(
    '/api/auth/select-company',
    { organization_id: organizationId },
    { headers: { Authorization: `Bearer ${accessToken}` } },
  )
  return response.data
}

export type ForgotPasswordRequest = {
  email: string
}

export type ForgotPasswordResponse = {
  detail: string
}

export async function forgotPassword(payload: ForgotPasswordRequest): Promise<ForgotPasswordResponse> {
  const response = await api.post<ForgotPasswordResponse>('/api/auth/forgot-password', payload)
  return response.data
}

export type ResetPasswordRequest = {
  token: string
  new_password: string
}

export type ResetPasswordResponse = {
  detail: string
}

export async function resetPassword(payload: ResetPasswordRequest): Promise<ResetPasswordResponse> {
  const response = await api.post<ResetPasswordResponse>('/api/auth/reset-password', payload)
  return response.data
}
