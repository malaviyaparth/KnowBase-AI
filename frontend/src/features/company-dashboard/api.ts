import api from '../../api/axios.js'
import { isForbiddenError, isUnauthorizedError, normalizeApiError } from '../../api/errors.js'

export type CompanyRole = 'CompanyOwner' | 'HR' | 'Manager' | 'Employee'

type PaginatedResponse = {
  total: number
}

export type CompanyDashboardMetrics = {
  departments: number | null
  members: number | null
  pendingInvitations: number | null
}

export type CompanyDashboardData = {
  metrics: CompanyDashboardMetrics
  departmentName: string | null
  partialErrorMessage: string | null
}

export class CompanyDashboardAccessError extends Error {
  readonly kind: 'unauthorized' | 'forbidden' | 'failed'

  constructor(kind: 'unauthorized' | 'forbidden' | 'failed', message: string) {
    super(message)
    this.kind = kind
  }
}

async function listTotal(
  path: string,
  accessToken: string,
  signal?: AbortSignal,
  params: Record<string, string | number> = { page: 1, page_size: 1 },
): Promise<number> {
  const response = await api.get<PaginatedResponse>(path, {
    headers: { Authorization: `Bearer ${accessToken}` },
    params,
    signal,
  })
  return response.data.total
}

export async function fetchCompanyDashboard(
  accessToken: string,
  role: CompanyRole,
  departmentId: string | null,
  signal?: AbortSignal,
): Promise<CompanyDashboardData> {
  if (role === 'Employee') {
    return {
      metrics: { departments: null, members: null, pendingInvitations: null },
      departmentName: null,
      partialErrorMessage: null,
    }
  }

  const [departmentResult, memberResult, invitationResult, departmentNameResult] = await Promise.allSettled([
    listTotal('/api/departments', accessToken, signal),
    listTotal('/api/members', accessToken, signal),
    listTotal('/api/members/invitations', accessToken, signal, {
      status: 'pending',
      page: 1,
      page_size: 1,
    }),
    departmentId
      ? api.get<{ name: string }>(`/api/departments/${departmentId}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal,
      }).then((response) => response.data.name)
      : Promise.resolve(null),
  ] as const)
  const results = [departmentResult, memberResult, invitationResult, departmentNameResult]
  const rejections = results
    .filter((result): result is PromiseRejectedResult => result.status === 'rejected')
    .map((result) => result.reason)
  const coreRejections = [departmentResult, memberResult, invitationResult]
    .filter((result): result is PromiseRejectedResult => result.status === 'rejected')

  if (rejections.some(isUnauthorizedError)) {
    throw new CompanyDashboardAccessError('unauthorized', 'Your session has expired. Please sign in again.')
  }
  if (rejections.some(isForbiddenError)) {
    throw new CompanyDashboardAccessError('forbidden', 'You do not have permission to view this organization dashboard.')
  }
  if (coreRejections.length === 3) {
    throw new CompanyDashboardAccessError(
      'failed',
      normalizeApiError(coreRejections[0].reason, 'We couldn’t load the organization dashboard. Please try again.').message,
    )
  }

  return {
    metrics: {
      departments: departmentResult.status === 'fulfilled' ? departmentResult.value : null,
      members: memberResult.status === 'fulfilled' ? memberResult.value : null,
      pendingInvitations: invitationResult.status === 'fulfilled' ? invitationResult.value : null,
    },
    departmentName: departmentNameResult.status === 'fulfilled' ? departmentNameResult.value : null,
    partialErrorMessage: rejections.length > 0
      ? 'Some organization statistics could not be loaded. Available data is shown below.'
      : null,
  }
}
