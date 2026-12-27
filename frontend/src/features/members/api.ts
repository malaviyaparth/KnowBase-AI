import api from '../../api/axios.js'

export type MemberRole = 'CompanyOwner' | 'Manager' | 'HR' | 'Employee'

export type Member = {
  id: string
  user_id: string
  organization_id: string
  username: string
  email: string
  full_name: string
  role: MemberRole
  department_id: string | null
  department_name: string | null
  is_active: boolean
  created_at: string
  updated_at: string
}

export type MemberListResponse = {
  items: Member[]
  total: number
  page: number
  page_size: number
}

export type MemberListParams = {
  page: number
  page_size: number
  search?: string
  role?: MemberRole
  department_id?: string
  is_active?: boolean
}

function authConfig(accessToken: string, signal?: AbortSignal) {
  return { headers: { Authorization: `Bearer ${accessToken}` }, signal }
}

export async function listMembers(
  accessToken: string,
  params: MemberListParams,
  signal?: AbortSignal,
): Promise<MemberListResponse> {
  const response = await api.get<MemberListResponse>('/api/members', {
    ...authConfig(accessToken, signal),
    params,
  })
  return response.data
}

export async function getMember(accessToken: string, membershipId: string, signal?: AbortSignal): Promise<Member> {
  const response = await api.get<Member>(`/api/members/${membershipId}`, authConfig(accessToken, signal))
  return response.data
}

export async function setMemberStatus(
  accessToken: string,
  membershipId: string,
  isActive: boolean,
): Promise<Member> {
  const response = await api.patch<Member>(
    `/api/members/${membershipId}/status`,
    { is_active: isActive },
    authConfig(accessToken),
  )
  return response.data
}

export async function removeMember(accessToken: string, membershipId: string): Promise<void> {
  await api.delete(`/api/members/${membershipId}`, authConfig(accessToken))
}