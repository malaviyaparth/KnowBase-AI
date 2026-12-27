import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Eye, LoaderCircle, RefreshCw, Search, Shield, UserRound, UserRoundX } from 'lucide-react'
import type { LoginMembership, LoginUser } from '../../api/auth.js'
import { isUnauthorizedError, normalizeApiError } from '../../api/errors.js'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.js'
import { PageHeader } from '../../components/ui/PageHeader.js'
import { Pagination } from '../../components/ui/Pagination.js'
import { EmptyState, ErrorNotice } from '../../components/ui/StateNotice.js'
import { StatusBadge } from '../../components/ui/StatusBadge.js'
import { listDepartments, type Department } from '../../features/departments/api.js'
import {
  getMember,
  listMembers,
  removeMember,
  setMemberStatus,
  type Member,
  type MemberListParams,
  type MemberListResponse,
  type MemberRole,
} from '../../features/members/api.js'
import type { CompanyRole } from '../../features/company-dashboard/api.js'
import { OrganizationLayout } from '../../layouts/OrganizationLayout.js'
import './MemberManagementPage.css'

const PAGE_SIZE = 20
const MEMBER_ROLES: MemberRole[] = ['CompanyOwner', 'Manager', 'HR', 'Employee']

type MemberManagementPageProps = {
  accessToken: string
  user: LoginUser
  membership: LoginMembership
  onLogout: () => void
  onSwitchOrganization?: () => void
  onSessionExpired: () => void
}

type AppliedFilters = {
  search: string
  role: MemberRole | ''
  departmentId: string
  active: '' | 'active' | 'inactive'
}

type PageError = { message: string; forbidden: boolean } | null
type Confirmation = { kind: 'status'; member: Member } | { kind: 'remove'; member: Member } | null

function roleLabel(role: MemberRole): string {
  if (role === 'CompanyOwner') return 'Company Owner'
  return role
}

function formatDate(value: string, options?: Intl.DateTimeFormatOptions): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString(undefined, options)
}

function canManageMember(actorRole: CompanyRole, actorUserId: string, actorDepartmentId: string | null, member: Member): boolean {
  if (member.user_id === actorUserId) return false
  if (member.role === 'CompanyOwner') return false
  if (actorRole === 'CompanyOwner') return true
  if (member.role !== 'Employee') return false
  if (actorRole === 'HR') return true
  return actorRole === 'Manager' && Boolean(actorDepartmentId) && member.department_id === actorDepartmentId
}

function MemberManagementPage({
  accessToken,
  user,
  membership,
  onLogout,
  onSwitchOrganization,
  onSessionExpired,
}: MemberManagementPageProps) {
  const actorRole = membership.role as CompanyRole
  const visibleRoleOptions: MemberRole[] = actorRole === 'CompanyOwner' ? MEMBER_ROLES : ['Employee']
  const [members, setMembers] = useState<MemberListResponse | null>(null)
  const [departments, setDepartments] = useState<Department[]>([])
  const [departmentError, setDepartmentError] = useState<string | null>(null)
  const [departmentsLoading, setDepartmentsLoading] = useState(true)
  const [isLoading, setIsLoading] = useState(true)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [error, setError] = useState<PageError>(null)
  const [searchInput, setSearchInput] = useState('')
  const [roleInput, setRoleInput] = useState<MemberRole | ''>('')
  const [departmentInput, setDepartmentInput] = useState('')
  const [activeInput, setActiveInput] = useState<AppliedFilters['active']>('')
  const [filters, setFilters] = useState<AppliedFilters>({ search: '', role: '', departmentId: '', active: '' })
  const [page, setPage] = useState(1)
  const [reloadCount, setReloadCount] = useState(0)
  const [successMessage, setSuccessMessage] = useState('')
  const [confirmation, setConfirmation] = useState<Confirmation>(null)
  const [mutationPending, setMutationPending] = useState(false)
  const [mutationError, setMutationError] = useState<string | null>(null)
  const [detailsId, setDetailsId] = useState<string | null>(null)
  const [details, setDetails] = useState<Member | null>(null)
  const [detailsLoading, setDetailsLoading] = useState(false)
  const [detailsError, setDetailsError] = useState<string | null>(null)
  const [detailsReloadCount, setDetailsReloadCount] = useState(0)
  const [refreshDepartments, setRefreshDepartments] = useState(0)
  const detailsDialogRef = useRef<HTMLDialogElement>(null)
  const detailsTriggerRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    document.title = `${membership.name} Members · KnowBase AI`
  }, [membership.name])

  useEffect(() => {
    if (actorRole === 'Employee') return
    const controller = new AbortController()
    listDepartments(accessToken, { page: 1, page_size: 100 }, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        setDepartments(result.items)
        setDepartmentError(null)
      })
      .catch((requestError: unknown) => {
        if (controller.signal.aborted) return
        if (isUnauthorizedError(requestError)) {
          onSessionExpired()
          return
        }
        setDepartmentError(normalizeApiError(requestError, 'Department filters are unavailable.').message)
      })
      .finally(() => {
        if (!controller.signal.aborted) setDepartmentsLoading(false)
      })
    return () => controller.abort()
  }, [accessToken, actorRole, onSessionExpired, refreshDepartments])

  useEffect(() => {
    if (actorRole === 'Employee') return
    const controller = new AbortController()
    const params: MemberListParams = {
      page,
      page_size: PAGE_SIZE,
      ...(filters.search ? { search: filters.search } : {}),
      ...(filters.role ? { role: filters.role } : {}),
      ...(filters.departmentId ? { department_id: filters.departmentId } : {}),
      ...(filters.active ? { is_active: filters.active === 'active' } : {}),
    }
    listMembers(accessToken, params, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        setMembers(result)
        setError(null)
      })
      .catch((requestError: unknown) => {
        if (controller.signal.aborted) return
        if (isUnauthorizedError(requestError)) {
          onSessionExpired()
          return
        }
        const normalized = normalizeApiError(requestError, 'We couldn’t load organization members. Please try again.')
        setError({ message: normalized.message, forbidden: normalized.kind === 'forbidden' })
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false)
          setIsRefreshing(false)
        }
      })
    return () => controller.abort()
  }, [accessToken, actorRole, filters, onSessionExpired, page, reloadCount])

  useEffect(() => {
    if (!detailsId) return
    const dialog = detailsDialogRef.current
    if (dialog && typeof dialog.showModal === 'function' && !dialog.open) dialog.showModal()
    else dialog?.setAttribute('open', '')
    const controller = new AbortController()
    getMember(accessToken, detailsId, controller.signal)
      .then((result) => { if (!controller.signal.aborted) setDetails(result) })
      .catch((requestError: unknown) => {
        if (controller.signal.aborted) return
        if (isUnauthorizedError(requestError)) {
          onSessionExpired()
          return
        }
        setDetailsError(normalizeApiError(requestError, 'We couldn’t load member details. Please try again.').message)
      })
      .finally(() => { if (!controller.signal.aborted) setDetailsLoading(false) })
    return () => controller.abort()
  }, [accessToken, detailsId, detailsReloadCount, onSessionExpired])

  useEffect(() => {
    if (detailsId || !detailsTriggerRef.current) return
    detailsTriggerRef.current.focus()
    detailsTriggerRef.current = null
  }, [detailsId])

  const handleFilterSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const nextFilters: AppliedFilters = {
      search: searchInput.trim(),
      role: roleInput,
      departmentId: departmentInput,
      active: activeInput,
    }
    setFilters(nextFilters)
    setPage(1)
    setIsLoading(true)
    setError(null)
    setSuccessMessage('')
  }

  const handleRefresh = () => {
    if (isLoading || isRefreshing) return
    setIsRefreshing(true)
    setError(null)
    setSuccessMessage('')
    setReloadCount((count) => count + 1)
  }

  const openDetails = (memberId: string, trigger: HTMLButtonElement) => {
    detailsTriggerRef.current = trigger
    setDetailsId(memberId)
    setDetails(null)
    setDetailsError(null)
    setDetailsLoading(true)
  }

  const closeDetails = () => {
    setDetailsId(null)
    setDetails(null)
    setDetailsError(null)
  }

  const retryDetails = () => {
    if (!detailsId || detailsLoading) return
    setDetailsLoading(true)
    setDetailsError(null)
    setDetailsReloadCount((count) => count + 1)
  }

  const handleConfirmMutation = async () => {
    if (!confirmation || mutationPending) return
    setMutationPending(true)
    setMutationError(null)
    try {
      if (confirmation.kind === 'status') {
        const nextActive = !confirmation.member.is_active
        await setMemberStatus(accessToken, confirmation.member.id, nextActive)
        setSuccessMessage(`${confirmation.member.full_name} is now ${nextActive ? 'active' : 'inactive'}.`)
      } else {
        await removeMember(accessToken, confirmation.member.id)
        setSuccessMessage(`${confirmation.member.full_name} was removed from this member list. This is a soft removal; the account may be reactivated through a future invitation.`)
      }
      setConfirmation(null)
      setIsLoading(true)
      setReloadCount((count) => count + 1)
    } catch (requestError) {
      if (isUnauthorizedError(requestError)) {
        onSessionExpired()
        return
      }
      setMutationError(normalizeApiError(requestError, 'We couldn’t update this membership. Please try again.').message)
    } finally {
      setMutationPending(false)
    }
  }

  const closeConfirmation = () => {
    if (mutationPending) return
    setConfirmation(null)
    setMutationError(null)
  }

  const total = members?.total ?? 0
  const removeTarget = confirmation?.kind === 'remove' ? confirmation.member : null
  const statusTarget = confirmation?.kind === 'status' ? confirmation.member : null

  return (
    <OrganizationLayout
      role={actorRole}
      organizationName={membership.name}
      userFullName={user.full_name}
      onLogout={onLogout}
      onSwitchOrganization={onSwitchOrganization}
    >
      <div className="member-page">
        <PageHeader
          eyebrow="Organization workspace"
          title="Members"
          description="View organization memberships and manage members within your role’s access scope."
          actions={(
            <button className="kb-btn kb-btn-secondary" type="button" onClick={handleRefresh} disabled={isLoading || isRefreshing}>
              {isRefreshing ? <><LoaderCircle size={15} className="loading-icon" aria-hidden="true" />Refreshing…</> : <><RefreshCw size={15} aria-hidden="true" />Refresh</>}
            </button>
          )}
        />

        {successMessage && <ErrorNotice tone="success" message={successMessage} onDismiss={() => setSuccessMessage('')} />}

        <section className="member-content" aria-label="Organization member list">
          <div className="member-list-heading">
            <div>
              <h2>Organization members</h2>
              <p>{members ? `${total.toLocaleString()} ${total === 1 ? 'member' : 'members'} in your access scope` : 'Members visible in your access scope'}</p>
            </div>
          </div>

          {departmentError && <ErrorNotice tone="warning" message={departmentError} onRetry={() => { setDepartmentsLoading(true); setDepartmentError(null); setRefreshDepartments((count) => count + 1) }} retryLabel="Retry department filters" />}

          <div className="kb-filters-panel">
            <form className="kb-filters-form member-filters" onSubmit={handleFilterSubmit}>
              <div className="kb-filter-search">
                <label className="kb-filter-label" htmlFor="member-search">Search members</label>
                <div className="member-search-control">
                  <Search size={16} aria-hidden="true" />
                  <input id="member-search" className="kb-control" type="search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Name, username, or email" />
                </div>
              </div>
              <div className="kb-filter-select-wrap">
                <label className="kb-filter-label" htmlFor="member-role-filter">Role</label>
                <select id="member-role-filter" className="kb-control" value={roleInput} onChange={(event) => setRoleInput(event.target.value as MemberRole | '')}>
                  <option value="">All roles in scope</option>
                  {visibleRoleOptions.map((role) => <option key={role} value={role}>{roleLabel(role)}</option>)}
                </select>
              </div>
              <div className="kb-filter-select-wrap">
                <label className="kb-filter-label" htmlFor="member-department-filter">Department</label>
                <select id="member-department-filter" className="kb-control" value={departmentInput} onChange={(event) => setDepartmentInput(event.target.value)} disabled={departmentsLoading || departments.length === 0}>
                  <option value="">All departments in scope</option>
                  {departments.map((department) => <option value={department.id} key={department.id}>{department.name}</option>)}
                </select>
              </div>
              <div className="kb-filter-select-wrap">
                <label className="kb-filter-label" htmlFor="member-status-filter">Membership status</label>
                <select id="member-status-filter" className="kb-control" value={activeInput} onChange={(event) => setActiveInput(event.target.value as AppliedFilters['active'])}>
                  <option value="">All statuses</option>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
              <div className="kb-filter-actions">
                <button className="kb-btn kb-btn-secondary" type="submit" disabled={isLoading}>
                  <Search size={15} aria-hidden="true" />Apply filters
                </button>
              </div>
            </form>
          </div>

          {isLoading && !members ? (
            <div className="member-loading" role="status" aria-label="Loading members" aria-busy="true">
              <LoaderCircle size={20} className="loading-icon" aria-hidden="true" /><span>Loading members…</span>
            </div>
          ) : error ? (
            <ErrorNotice message={error.message} onRetry={error.forbidden ? undefined : handleRefresh} />
          ) : members && members.items.length === 0 ? (
            <EmptyState
              icon={<UserRound size={20} />}
              title={filters.search || filters.role || filters.departmentId || filters.active ? 'No matching members' : 'No members in your access scope'}
              description={filters.search || filters.role || filters.departmentId || filters.active
                ? 'Adjust or clear the filters to see other members you are authorized to view.'
                : actorRole === 'Manager' && !membership.department_id
                  ? 'You are not assigned to a department, so no member records are available.'
                  : actorRole === 'HR'
                    ? 'There are no employee memberships available in your access scope.'
                    : 'No active organization memberships were returned.'}
            />
          ) : members ? (
            <div className="member-table-card" aria-busy={isLoading}>
              {isLoading && <p className="member-updating" role="status">Updating member list…</p>}
              <div className="member-table-region" role="region" aria-label="Members table" tabIndex={0}>
                <table className="member-table">
                  <caption className="kb-visually-hidden">Members in {membership.name}, limited to your access scope</caption>
                  <thead>
                    <tr><th scope="col">Member</th><th scope="col">Role</th><th scope="col">Department</th><th scope="col">Status</th><th scope="col">Joined</th><th scope="col"><span className="kb-visually-hidden">Actions</span></th></tr>
                  </thead>
                  <tbody>
                    {members.items.map((member) => {
                      const canManage = canManageMember(actorRole, user.id, membership.department_id, member)
                      return (
                        <tr key={member.id}>
                          <td data-label="Member">
                            <div className="member-person">
                              <span className="member-avatar" aria-hidden="true"><UserRound size={16} /></span>
                              <span className="member-person-copy"><strong>{member.full_name}</strong><span>{member.email}</span></span>
                            </div>
                          </td>
                          <td data-label="Role"><span className="member-role"><Shield size={14} aria-hidden="true" />{roleLabel(member.role)}</span></td>
                          <td data-label="Department">{member.department_name || 'Unassigned'}</td>
                          <td data-label="Status"><StatusBadge label={member.is_active ? 'Active' : 'Inactive'} tone={member.is_active ? 'success' : 'neutral'} /></td>
                          <td data-label="Joined"><time dateTime={member.created_at}>{formatDate(member.created_at, { year: 'numeric', month: 'short', day: 'numeric' })}</time></td>
                          <td data-label="Actions">
                            <div className="kb-row-actions">
                              <button className="kb-btn kb-btn-ghost kb-btn-sm" type="button" aria-label={`View ${member.full_name} details`} onClick={(event) => openDetails(member.id, event.currentTarget)}><Eye size={15} aria-hidden="true" /><span>View</span></button>
                              {canManage && <>
                                <button className="kb-btn kb-btn-ghost kb-btn-sm" type="button" aria-label={`${member.is_active ? 'Deactivate' : 'Activate'} ${member.full_name}`} onClick={() => { setMutationError(null); setConfirmation({ kind: 'status', member }) }}>{member.is_active ? 'Deactivate' : 'Activate'}</button>
                                <button className="kb-btn kb-btn-danger-outline kb-btn-sm" type="button" aria-label={`Remove ${member.full_name}`} onClick={() => { setMutationError(null); setConfirmation({ kind: 'remove', member }) }}><UserRoundX size={14} aria-hidden="true" /><span>Remove</span></button>
                              </>}
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <Pagination
                page={members.page}
                pageSize={members.page_size}
                total={members.total}
                disabled={isLoading}
                itemLabel="members"
                onPageChange={(nextPage) => { setPage(nextPage); setIsLoading(true); setError(null) }}
              />
              <p className="member-removal-note">Removing a member soft-deletes this organization membership; it does not delete the person’s global account or other organization memberships.</p>
            </div>
          ) : null}
        </section>
      </div>

      {detailsId && <dialog
        ref={detailsDialogRef}
        className="kb-dialog member-dialog"
        aria-labelledby="member-details-title"
        onCancel={(event) => { event.preventDefault(); closeDetails() }}
      >
        <div className="member-dialog-body">
          <div className="kb-dialog-header">
            <h2 id="member-details-title" className="kb-dialog-title">Member details</h2>
            <button className="kb-dialog-close" type="button" onClick={closeDetails} aria-label="Close member details">×</button>
          </div>
          {detailsLoading ? <div className="member-loading member-detail-loading" role="status"><LoaderCircle size={18} className="loading-icon" aria-hidden="true" />Loading member details…</div> : detailsError ? <ErrorNotice message={detailsError} onRetry={retryDetails} /> : details ? (
            <dl className="member-detail-list">
              <div><dt>Full name</dt><dd>{details.full_name}</dd></div>
              <div><dt>Email</dt><dd><a href={`mailto:${details.email}`}>{details.email}</a></dd></div>
              <div><dt>Username</dt><dd>{details.username}</dd></div>
              <div><dt>Organization role</dt><dd>{roleLabel(details.role)}</dd></div>
              <div><dt>Department</dt><dd>{details.department_name || 'Unassigned'}</dd></div>
              <div><dt>Membership status</dt><dd><StatusBadge label={details.is_active ? 'Active' : 'Inactive'} tone={details.is_active ? 'success' : 'neutral'} /></dd></div>
              <div><dt>Joined</dt><dd><time dateTime={details.created_at}>{formatDate(details.created_at, { dateStyle: 'long' })}</time></dd></div>
              <div><dt>Last updated</dt><dd><time dateTime={details.updated_at}>{formatDate(details.updated_at, { dateStyle: 'long' })}</time></dd></div>
            </dl>
          ) : null}
          <div className="kb-dialog-actions"><button className="kb-btn kb-btn-secondary" type="button" onClick={closeDetails}>Close</button></div>
        </div>
      </dialog>}

      <ConfirmDialog
        open={Boolean(confirmation)}
        title={statusTarget ? `${statusTarget.is_active ? 'Deactivate' : 'Activate'} membership?` : 'Remove member from organization?'}
        description={statusTarget
          ? `${statusTarget.is_active ? 'Deactivate' : 'Activate'} ${statusTarget.full_name}’s membership in ${membership.name}? This affects this organization membership only.`
          : `Remove ${removeTarget?.full_name} from this organization? Their membership will be soft-deleted. Their global account and memberships in other organizations will not be deleted.`}
        confirmLabel={statusTarget ? (statusTarget.is_active ? 'Deactivate membership' : 'Activate membership') : 'Remove member'}
        tone={statusTarget?.is_active || removeTarget ? 'danger' : 'primary'}
        isPending={mutationPending}
        errorMessage={mutationError}
        onConfirm={handleConfirmMutation}
        onCancel={closeConfirmation}
      />
    </OrganizationLayout>
  )
}

export default MemberManagementPage
