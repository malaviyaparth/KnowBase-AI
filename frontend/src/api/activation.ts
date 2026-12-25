import api from './axios.js'

export type ActivationPurpose = 'admin_invite' | 'owner_activation' | 'member_invite'

export type ActivationPreview = {
  purpose: string
  email: string
  full_name: string | null
  company: string | null
  role: string | null
  account_exists: boolean
}

export type ActivationCompleteRequest = {
  token: string
  username?: string
  full_name?: string
  password: string
}

export type ActivationCompleteResponse = {
  detail: string
  purpose: string
  user_id: string
  email: string
  username: string
}

export async function validateActivationToken(token: string): Promise<ActivationPreview> {
  const response = await api.post<ActivationPreview>('/api/activation/validate', { token })
  return response.data
}

export async function completeActivation(
  payload: ActivationCompleteRequest,
): Promise<ActivationCompleteResponse> {
  const response = await api.post<ActivationCompleteResponse>('/api/activation/complete', payload)
  return response.data
}
