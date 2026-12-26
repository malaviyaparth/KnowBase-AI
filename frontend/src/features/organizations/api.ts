import api from '../../api/axios.js'
import {
  listOrganizations,
  type ListOrganizationsParams,
  type OrganizationListItem,
  type PaginatedResponse,
} from '../platform/api.js'

export { listOrganizations }
export type { ListOrganizationsParams, OrganizationListItem, PaginatedResponse }

/**
 * Activate or deactivate an organization via platform admin status update.
 */
export async function setOrganizationStatus(
  accessToken: string,
  organizationId: string,
  isActive: boolean,
): Promise<OrganizationListItem> {
  const { data } = await api.patch<OrganizationListItem>(
    `/api/admin/organizations/${encodeURIComponent(organizationId)}/status`,
    { is_active: isActive },
    { headers: { Authorization: `Bearer ${accessToken}` } },
  )
  return data
}
