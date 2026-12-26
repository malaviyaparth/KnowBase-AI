import api from '../../api/axios.js'
import { isForbiddenError, isUnauthorizedError, normalizeApiError } from '../../api/errors.js'

export type PaginatedResponse<T> = {
  items: T[]
  total: number
  page: number
  page_size: number
}

export type AdminListItem = {
  id: string
  username: string
  email: string
  full_name: string
  role: string | null
  organization_id: string | null
  department_id: string | null
  is_active: boolean
  deleted_at: string | null
  created_at: string
  updated_at: string
  last_login_at: string | null
}

export type AdminInvitationStatus = 'pending' | 'used' | 'revoked' | 'expired'

export type AdminInvitationItem = {
  id: string
  email: string
  purpose: string
  status: AdminInvitationStatus
  role_id: number | null
  invited_by: string | null
  expires_at: string
  used_at: string | null
  revoked_at: string | null
  created_at: string
}

export type RegistrationDocumentSummary = {
  id: string
  original_name: string
  size_bytes: number
  created_at: string
}

export type CompanyRequestStatus = 'pending' | 'approved' | 'activated' | 'rejected'

export type CompanyRequestItem = {
  id: string
  company_name: string
  owner_name: string
  email: string
  phone: string | null
  status: CompanyRequestStatus
  rejection_reason: string | null
  reviewed_by: string | null
  reviewed_at: string | null
  organization_id: string | null
  created_at: string
  updated_at: string
  documents: RegistrationDocumentSummary[]
}

export type OrganizationListItem = {
  id: string
  name: string
  code: string
  description: string | null
  is_active: boolean
  created_by: string | null
  created_at: string
  updated_at: string
}

export type ListAdminsParams = {
  search?: string
  is_active?: boolean
  include_deleted?: boolean
  page?: number
  page_size?: number
}

export type ListAdminInvitationsParams = {
  status?: AdminInvitationStatus
  page?: number
  page_size?: number
}

export type ListCompanyRequestsParams = {
  status?: CompanyRequestStatus
  search?: string
  page?: number
  page_size?: number
}

export type ListOrganizationsParams = {
  is_active?: boolean
  search?: string
  page?: number
  page_size?: number
}

export async function listAdmins(
  accessToken: string,
  params: ListAdminsParams = {},
  signal?: AbortSignal,
): Promise<PaginatedResponse<AdminListItem>> {
  const response = await api.get<PaginatedResponse<AdminListItem>>('/api/superadmin/admins/', {
    headers: { Authorization: `Bearer ${accessToken}` },
    params,
    signal,
  })
  return response.data
}

export async function listAdminInvitations(
  accessToken: string,
  params: ListAdminInvitationsParams = {},
  signal?: AbortSignal,
): Promise<PaginatedResponse<AdminInvitationItem>> {
  const response = await api.get<PaginatedResponse<AdminInvitationItem>>('/api/superadmin/admins/invitations', {
    headers: { Authorization: `Bearer ${accessToken}` },
    params,
    signal,
  })
  return response.data
}

export async function listCompanyRequests(
  accessToken: string,
  params: ListCompanyRequestsParams = {},
  signal?: AbortSignal,
): Promise<PaginatedResponse<CompanyRequestItem>> {
  const response = await api.get<PaginatedResponse<CompanyRequestItem>>('/api/admin/company-requests', {
    headers: { Authorization: `Bearer ${accessToken}` },
    params,
    signal,
  })
  return response.data
}

export async function listOrganizations(
  accessToken: string,
  params: ListOrganizationsParams = {},
  signal?: AbortSignal,
): Promise<PaginatedResponse<OrganizationListItem>> {
  const response = await api.get<PaginatedResponse<OrganizationListItem>>('/api/admin/organizations', {
    headers: { Authorization: `Bearer ${accessToken}` },
    params,
    signal,
  })
  return response.data
}

export type SuperAdminDashboardMetrics = {
  totalAdmins: number | null
  activeAdmins: number | null
  pendingAdminInvitations: number | null
  pendingCompanyRequests: number | null
  approvedCompanyRequests: number | null
  totalOrganizations: number | null
  activeOrganizations: number | null
}

export type SuperAdminDashboardData = {
  metrics: SuperAdminDashboardMetrics
  recentPendingRequests: CompanyRequestItem[]
  recentOrganizations: OrganizationListItem[]
  partialErrorMessage: string | null
}

export type AdminDashboardMetrics = {
  pendingCompanyRequests: number | null
  approvedCompanyRequests: number | null
  rejectedCompanyRequests: number | null
  totalOrganizations: number | null
  activeOrganizations: number | null
}

export type AdminDashboardData = {
  metrics: AdminDashboardMetrics
  recentPendingRequests: CompanyRequestItem[]
  recentOrganizations: OrganizationListItem[]
  partialErrorMessage: string | null
}

export class DashboardAccessError extends Error {
  readonly kind: 'unauthorized' | 'forbidden' | 'failed'

  constructor(kind: 'unauthorized' | 'forbidden' | 'failed', message: string) {
    super(message)
    this.kind = kind
  }
}

async function settleDashboardQueries<T extends readonly Promise<unknown>[]>(
  queries: T,
  forbiddenMessage: string,
  failedFallbackMessage: string,
): Promise<{
  results: { [K in keyof T]: PromiseSettledResult<Awaited<T[K]>> }
  partialErrorMessage: string | null
}> {
  const results = (await Promise.allSettled(queries)) as {
    [K in keyof T]: PromiseSettledResult<Awaited<T[K]>>
  }

  const rejections = results
    .filter((result): result is PromiseRejectedResult => result.status === 'rejected')
    .map((result) => result.reason)

  if (rejections.some((reason) => isUnauthorizedError(reason))) {
    throw new DashboardAccessError('unauthorized', 'Your session has expired. Please sign in again.')
  }

  if (rejections.some((reason) => isForbiddenError(reason))) {
    throw new DashboardAccessError('forbidden', forbiddenMessage)
  }

  if (rejections.length === results.length) {
    const firstNormalized = normalizeApiError(rejections[0], failedFallbackMessage)
    throw new DashboardAccessError('failed', firstNormalized.message)
  }

  return {
    results,
    partialErrorMessage:
      rejections.length > 0
        ? 'Some platform statistics could not be loaded right now. Showing available data.'
        : null,
  }
}

export async function fetchSuperAdminDashboard(
  accessToken: string,
  signal?: AbortSignal,
): Promise<SuperAdminDashboardData> {
  const { results, partialErrorMessage } = await settleDashboardQueries(
    [
      listAdmins(accessToken, { page: 1, page_size: 1 }, signal),
      listAdmins(accessToken, { is_active: true, page: 1, page_size: 1 }, signal),
      listAdminInvitations(accessToken, { status: 'pending', page: 1, page_size: 1 }, signal),
      listCompanyRequests(accessToken, { status: 'pending', page: 1, page_size: 5 }, signal),
      listCompanyRequests(accessToken, { status: 'approved', page: 1, page_size: 1 }, signal),
      listOrganizations(accessToken, { page: 1, page_size: 5 }, signal),
      listOrganizations(accessToken, { is_active: true, page: 1, page_size: 1 }, signal),
    ] as const,
    'SuperAdmin access is required to view this dashboard.',
    'We couldn’t load the SuperAdmin dashboard. Please try again.',
  )

  const [
    allAdminsRes,
    activeAdminsRes,
    pendingInvitesRes,
    pendingRequestsRes,
    approvedRequestsRes,
    allOrgsRes,
    activeOrgsRes,
  ] = results

  return {
    metrics: {
      totalAdmins: allAdminsRes.status === 'fulfilled' ? allAdminsRes.value.total : null,
      activeAdmins: activeAdminsRes.status === 'fulfilled' ? activeAdminsRes.value.total : null,
      pendingAdminInvitations: pendingInvitesRes.status === 'fulfilled' ? pendingInvitesRes.value.total : null,
      pendingCompanyRequests: pendingRequestsRes.status === 'fulfilled' ? pendingRequestsRes.value.total : null,
      approvedCompanyRequests: approvedRequestsRes.status === 'fulfilled' ? approvedRequestsRes.value.total : null,
      totalOrganizations: allOrgsRes.status === 'fulfilled' ? allOrgsRes.value.total : null,
      activeOrganizations: activeOrgsRes.status === 'fulfilled' ? activeOrgsRes.value.total : null,
    },
    recentPendingRequests: pendingRequestsRes.status === 'fulfilled' ? pendingRequestsRes.value.items : [],
    recentOrganizations: allOrgsRes.status === 'fulfilled' ? allOrgsRes.value.items : [],
    partialErrorMessage,
  }
}

export async function fetchAdminDashboard(
  accessToken: string,
  signal?: AbortSignal,
): Promise<AdminDashboardData> {
  const { results, partialErrorMessage } = await settleDashboardQueries(
    [
      listCompanyRequests(accessToken, { status: 'pending', page: 1, page_size: 5 }, signal),
      listCompanyRequests(accessToken, { status: 'approved', page: 1, page_size: 1 }, signal),
      listCompanyRequests(accessToken, { status: 'rejected', page: 1, page_size: 1 }, signal),
      listOrganizations(accessToken, { page: 1, page_size: 5 }, signal),
      listOrganizations(accessToken, { is_active: true, page: 1, page_size: 1 }, signal),
    ] as const,
    'Admin access is required to view this dashboard.',
    'We couldn’t load the Admin dashboard. Please try again.',
  )

  const [
    pendingRequestsRes,
    approvedRequestsRes,
    rejectedRequestsRes,
    allOrgsRes,
    activeOrgsRes,
  ] = results

  return {
    metrics: {
      pendingCompanyRequests: pendingRequestsRes.status === 'fulfilled' ? pendingRequestsRes.value.total : null,
      approvedCompanyRequests: approvedRequestsRes.status === 'fulfilled' ? approvedRequestsRes.value.total : null,
      rejectedCompanyRequests: rejectedRequestsRes.status === 'fulfilled' ? rejectedRequestsRes.value.total : null,
      totalOrganizations: allOrgsRes.status === 'fulfilled' ? allOrgsRes.value.total : null,
      activeOrganizations: activeOrgsRes.status === 'fulfilled' ? activeOrgsRes.value.total : null,
    },
    recentPendingRequests: pendingRequestsRes.status === 'fulfilled' ? pendingRequestsRes.value.items : [],
    recentOrganizations: allOrgsRes.status === 'fulfilled' ? allOrgsRes.value.items : [],
    partialErrorMessage,
  }
}
