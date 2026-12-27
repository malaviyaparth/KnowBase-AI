import api from '../../api/axios.js'

export type MemberInvitationStatus = 'pending' | 'used' | 'revoked' | 'expired'
export type InvitableMemberRole = 'Manager' | 'HR' | 'Employee'

export type MemberInvitation = {
  id: string
  email: string
  full_name: string | null
  purpose: string
  status: MemberInvitationStatus
  role: string | null
  organization_id: string
  department_id: string | null
  invited_by: string | null
  expires_at: string
  used_at: string | null
  revoked_at: string | null
  created_at: string
}

export type MemberInvitationListResponse = {
  items: MemberInvitation[]
  total: number
  page: number
  page_size: number
}

export type MemberInvitationListParams = {
  status?: MemberInvitationStatus
  page: number
  page_size: number
}

export type MemberInvitationPayload = {
  email: string
  full_name: string
  role: InvitableMemberRole
  department_id?: string
}

function authConfig(accessToken: string, signal?: AbortSignal) {
  return { headers: { Authorization: `Bearer ${accessToken}` }, signal }
}

export async function listMemberInvitations(
  accessToken: string,
  params: MemberInvitationListParams,
  signal?: AbortSignal,
): Promise<MemberInvitationListResponse> {
  const response = await api.get<MemberInvitationListResponse>('/api/members/invitations', {
    ...authConfig(accessToken, signal),
    params,
  })
  return response.data
}

export async function createMemberInvitation(
  accessToken: string,
  payload: MemberInvitationPayload,
): Promise<MemberInvitation> {
  const response = await api.post<MemberInvitation>(
    '/api/members/invitations',
    payload,
    authConfig(accessToken),
  )
  return response.data
}

export async function resendMemberInvitation(accessToken: string, invitationId: string): Promise<MemberInvitation> {
  const response = await api.post<MemberInvitation>(
    `/api/members/invitations/${invitationId}/resend`,
    undefined,
    authConfig(accessToken),
  )
  return response.data
}

export async function revokeMemberInvitation(accessToken: string, invitationId: string): Promise<void> {
  await api.delete(`/api/members/invitations/${invitationId}`, authConfig(accessToken))
}