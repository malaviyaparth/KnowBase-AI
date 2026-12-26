import api from '../../api/axios.js'
import {
  listAdminInvitations,
  listAdmins,
  type AdminInvitationItem,
  type AdminListItem,
} from '../platform/api.js'

export type {
  AdminInvitationItem,
  AdminInvitationStatus,
  AdminListItem,
  ListAdminInvitationsParams,
  ListAdminsParams,
  PaginatedResponse,
} from '../platform/api.js'

export { listAdmins, listAdminInvitations }

export async function getAdminDetail(
  accessToken: string,
  adminId: string,
  includeDeleted = false,
  signal?: AbortSignal,
): Promise<AdminListItem> {
  const response = await api.get<AdminListItem>(`/api/superadmin/admins/${adminId}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    params: { include_deleted: includeDeleted },
    signal,
  })
  return response.data
}

export async function setAdminStatus(
  accessToken: string,
  adminId: string,
  isActive: boolean,
): Promise<AdminListItem> {
  const response = await api.patch<AdminListItem>(
    `/api/superadmin/admins/${adminId}/status`,
    { is_active: isActive },
    { headers: { Authorization: `Bearer ${accessToken}` } },
  )
  return response.data
}

export async function softDeleteAdmin(
  accessToken: string,
  adminId: string,
): Promise<void> {
  await api.delete(`/api/superadmin/admins/${adminId}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
}

export async function createAdminInvitation(
  accessToken: string,
  email: string,
): Promise<AdminInvitationItem> {
  const response = await api.post<AdminInvitationItem>(
    '/api/superadmin/admins/invitations',
    { email },
    { headers: { Authorization: `Bearer ${accessToken}` } },
  )
  return response.data
}

export async function resendAdminInvitation(
  accessToken: string,
  invitationId: string,
): Promise<AdminInvitationItem> {
  const response = await api.post<AdminInvitationItem>(
    `/api/superadmin/admins/invitations/${invitationId}/resend`,
    undefined,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  )
  return response.data
}

export async function revokeAdminInvitation(
  accessToken: string,
  invitationId: string,
): Promise<void> {
  await api.delete(`/api/superadmin/admins/invitations/${invitationId}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
}
