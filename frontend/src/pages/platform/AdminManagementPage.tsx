import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Eye, MailPlus, RefreshCw, RotateCw, Search, Trash2, UserCheck, UserMinus, Users } from 'lucide-react'
import type { LoginUser } from '../../api/auth.js'
import { isUnauthorizedError, normalizeApiError } from '../../api/errors.js'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.js'
import { PageHeader } from '../../components/ui/PageHeader.js'
import { Pagination } from '../../components/ui/Pagination.js'
import { EmptyState, ErrorNotice } from '../../components/ui/StateNotice.js'
import { StatusBadge, type StatusTone } from '../../components/ui/StatusBadge.js'
import { AdminDetailDialog } from '../../features/admins/AdminDetailDialog.js'
import { InviteAdminDialog } from '../../features/admins/InviteAdminDialog.js'
import {
  listAdminInvitations,
  listAdmins,
  resendAdminInvitation,
  revokeAdminInvitation,
  setAdminStatus,
  softDeleteAdmin,
  type AdminInvitationItem,
  type AdminInvitationStatus,
  type AdminListItem,
  type PaginatedResponse,
} from '../../features/admins/api.js'
import { formatDashboardDate } from '../../features/platform/formatters.js'
import '../../features/platform/PlatformDashboard.css'
import { PlatformLayout } from '../../layouts/PlatformLayout.js'
import './AdminManagementPage.css'

type AdminManagementPageProps = {
  accessToken: string
  user: LoginUser
  onLogout: () => void
  onSessionExpired: () => void
}

type ActiveTab = 'admins' | 'invitations'

type StatusFilter = 'all' | 'active' | 'inactive'
type InviteStatusFilter = 'all' | AdminInvitationStatus

type PendingAction =
  | { type: 'toggle-status'; admin: AdminListItem; nextActive: boolean }
  | { type: 'soft-delete'; admin: AdminListItem }
  | { type: 'resend-invite'; invitation: AdminInvitationItem }
  | { type: 'revoke-invite'; invitation: AdminInvitationItem }

const PAGE_SIZE = 20

function invitationBadge(status: AdminInvitationStatus): { label: string; tone: StatusTone } {
  switch (status) {
    case 'pending':
      return { label: 'Pending', tone: 'warning' }
    case 'used':
      return { label: 'Used', tone: 'success' }
    case 'revoked':
      return { label: 'Revoked', tone: 'neutral' }
    case 'expired':
      return { label: 'Expired', tone: 'danger' }
  }
}

function AdminManagementPage({
  accessToken,
  user,
  onLogout,
  onSessionExpired,
}: AdminManagementPageProps) {
  const [activeTab, setActiveTab] = useState<ActiveTab>('admins')

  // Admin accounts query & state
  const [searchDraft, setSearchDraft] = useState('')
  const [searchTerm, setSearchTerm] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [includeDeleted, setIncludeDeleted] = useState(false)
  const [adminsPage, setAdminsPage] = useState(1)
  const [adminsData, setAdminsData] = useState<PaginatedResponse<AdminListItem> | null>(null)
  const [adminsLoading, setAdminsLoading] = useState(true)
  const [adminsError, setAdminsError] = useState<string | null>(null)
  const [adminsReloadKey, setAdminsReloadKey] = useState(0)

  // Invitations query & state
  const [inviteStatusFilter, setInviteStatusFilter] = useState<InviteStatusFilter>('all')
  const [invitesPage, setInvitesPage] = useState(1)
  const [invitesData, setInvitesData] = useState<PaginatedResponse<AdminInvitationItem> | null>(null)
  const [invitesLoading, setInvitesLoading] = useState(true)
  const [invitesError, setInvitesError] = useState<string | null>(null)
  const [invitesReloadKey, setInvitesReloadKey] = useState(0)

  // Dialog & action feedback state
  const [isInviteOpen, setIsInviteOpen] = useState(false)
  const [detailAdminId, setDetailAdminId] = useState<string | null>(null)
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null)
  const [isActionPending, setIsActionPending] = useState(false)
  const [actionDialogError, setActionDialogError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'danger'; message: string } | null>(null)

  const adminsTabRef = useRef<HTMLButtonElement>(null)
  const invitesTabRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    document.title = 'Admin Management · KnowBase AI'
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    let active = true

    listAdmins(
      accessToken,
      {
        search: searchTerm || undefined,
        is_active: statusFilter === 'all' ? undefined : statusFilter === 'active',
        include_deleted: includeDeleted,
        page: adminsPage,
        page_size: PAGE_SIZE,
      },
      controller.signal,
    )
      .then((response) => {
        if (!active) return
        setAdminsData(response)
        setAdminsError(null)
      })
      .catch((error: unknown) => {
        if (!active || controller.signal.aborted) return
        if (isUnauthorizedError(error)) {
          onSessionExpired()
          return
        }
        setAdminsError(normalizeApiError(error, 'We couldn’t load platform admins.').message)
      })
      .finally(() => {
        if (active) setAdminsLoading(false)
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [accessToken, adminsPage, adminsReloadKey, includeDeleted, onSessionExpired, searchTerm, statusFilter])

  useEffect(() => {
    const controller = new AbortController()
    let active = true

    listAdminInvitations(
      accessToken,
      {
        status: inviteStatusFilter === 'all' ? undefined : inviteStatusFilter,
        page: invitesPage,
        page_size: PAGE_SIZE,
      },
      controller.signal,
    )
      .then((response) => {
        if (!active) return
        setInvitesData(response)
        setInvitesError(null)
      })
      .catch((error: unknown) => {
        if (!active || controller.signal.aborted) return
        if (isUnauthorizedError(error)) {
          onSessionExpired()
          return
        }
        setInvitesError(normalizeApiError(error, 'We couldn’t load admin invitations.').message)
      })
      .finally(() => {
        if (active) setInvitesLoading(false)
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [accessToken, inviteStatusFilter, invitesPage, invitesReloadKey, onSessionExpired])

  const triggerAdminsReload = () => {
    setAdminsLoading(true)
    setAdminsError(null)
    setAdminsReloadKey((key) => key + 1)
  }

  const triggerInvitesReload = () => {
    setInvitesLoading(true)
    setInvitesError(null)
    setInvitesReloadKey((key) => key + 1)
  }

  const handleRefreshAll = () => {
    setFeedback(null)
    if (activeTab === 'admins') {
      triggerAdminsReload()
    } else {
      triggerInvitesReload()
    }
  }

  const handleSearchSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setAdminsLoading(true)
    setAdminsError(null)
    setAdminsPage(1)
    setSearchTerm(searchDraft.trim())
  }

  const handleClearAdminFilters = () => {
    setSearchDraft('')
    setSearchTerm('')
    setStatusFilter('all')
    setIncludeDeleted(false)
    setAdminsPage(1)
    setAdminsLoading(true)
    setAdminsError(null)
  }

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft' || event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      const nextTab: ActiveTab =
        event.key === 'Home'
          ? 'admins'
          : event.key === 'End'
            ? 'invitations'
            : activeTab === 'admins'
              ? 'invitations'
              : 'admins'
      setActiveTab(nextTab)
      if (nextTab === 'admins') {
        adminsTabRef.current?.focus()
      } else {
        invitesTabRef.current?.focus()
      }
    }
  }

  const handleConfirmAction = async () => {
    if (!pendingAction || isActionPending) return

    setIsActionPending(true)
    setActionDialogError(null)

    try {
      if (pendingAction.type === 'toggle-status') {
        const updated = await setAdminStatus(accessToken, pendingAction.admin.id, pendingAction.nextActive)
        setFeedback({
          tone: 'success',
          message: `${updated.full_name} has been ${updated.is_active ? 'activated' : 'deactivated'}.`,
        })
        setPendingAction(null)
        triggerAdminsReload()
      } else if (pendingAction.type === 'soft-delete') {
        await softDeleteAdmin(accessToken, pendingAction.admin.id)
        setFeedback({
          tone: 'success',
          message: `${pendingAction.admin.full_name} has been removed from active platform admins.`,
        })
        setPendingAction(null)
        const remainingOnPage = (adminsData?.items.length ?? 1) - 1
        if (remainingOnPage === 0 && adminsPage > 1) {
          setAdminsPage((page) => page - 1)
        }
        triggerAdminsReload()
      } else if (pendingAction.type === 'resend-invite') {
        const replacement = await resendAdminInvitation(accessToken, pendingAction.invitation.id)
        setFeedback({
          tone: 'success',
          message: `A new invitation email has been queued for ${replacement.email}.`,
        })
        setPendingAction(null)
        triggerInvitesReload()
      } else if (pendingAction.type === 'revoke-invite') {
        await revokeAdminInvitation(accessToken, pendingAction.invitation.id)
        setFeedback({
          tone: 'success',
          message: `The pending invitation for ${pendingAction.invitation.email} has been revoked.`,
        })
        setPendingAction(null)
        triggerInvitesReload()
      }
    } catch (error: unknown) {
      if (isUnauthorizedError(error)) {
        setPendingAction(null)
        onSessionExpired()
        return
      }
      setActionDialogError(normalizeApiError(error, 'We couldn’t complete that action. Please try again.').message)
    } finally {
      setIsActionPending(false)
    }
  }

  const confirmDialogProps = (() => {
    if (!pendingAction) return null
    switch (pendingAction.type) {
      case 'toggle-status':
        return pendingAction.nextActive
          ? {
              title: 'Activate Admin account',
              description: `Restore sign-in access for ${pendingAction.admin.full_name} (${pendingAction.admin.email})?`,
              confirmLabel: 'Activate Admin',
              tone: 'primary' as const,
            }
          : {
              title: 'Deactivate Admin account',
              description: `Deactivate ${pendingAction.admin.full_name} (${pendingAction.admin.email})? They will be blocked from signing in until reactivated.`,
              confirmLabel: 'Deactivate Admin',
              tone: 'danger' as const,
            }
      case 'soft-delete':
        return {
          title: 'Remove Admin account',
          description: `Soft-delete ${pendingAction.admin.full_name} (${pendingAction.admin.email})? Their access will be deactivated immediately and deleted Admin accounts cannot be restored.`,
          confirmLabel: 'Remove Admin',
          tone: 'danger' as const,
        }
      case 'resend-invite':
        return {
          title: 'Resend Admin invitation',
          description: `Send a fresh invitation email to ${pendingAction.invitation.email}? Any previously issued unused link for this email will stop working.`,
          confirmLabel: 'Resend Invitation',
          tone: 'primary' as const,
        }
      case 'revoke-invite':
        return {
          title: 'Revoke Admin invitation',
          description: `Revoke the pending invitation for ${pendingAction.invitation.email}? The emailed activation link will stop working.`,
          confirmLabel: 'Revoke Invitation',
          tone: 'danger' as const,
        }
    }
  })()

  const hasAdminFilters = Boolean(searchTerm || statusFilter !== 'all' || includeDeleted)

  return (
    <PlatformLayout role="SuperAdmin" userFullName={user.full_name} onLogout={onLogout}>
      <div className="admin-mgmt">
        <PageHeader
          eyebrow="Platform administration"
          title="Admin Management"
          description="Manage platform administrator accounts and one-time Admin invitations."
          actions={(
            <>
              <button
                type="button"
                className="kb-btn kb-btn-secondary"
                onClick={handleRefreshAll}
                disabled={activeTab === 'admins' ? adminsLoading : invitesLoading}
              >
                <RefreshCw size={15} aria-hidden="true" />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                className="kb-btn kb-btn-primary"
                onClick={() => {
                  setFeedback(null)
                  setIsInviteOpen(true)
                }}
              >
                <MailPlus size={15} aria-hidden="true" />
                <span>Invite Admin</span>
              </button>
            </>
          )}
        />

        {feedback && (
          <ErrorNotice
            tone={feedback.tone}
            message={feedback.message}
            onDismiss={() => setFeedback(null)}
          />
        )}

        <div className="admin-tabs-bar" role="tablist" aria-label="Admin management sections">
          <button
            ref={adminsTabRef}
            type="button"
            role="tab"
            id="tab-admins"
            className="admin-tab"
            aria-selected={activeTab === 'admins'}
            tabIndex={activeTab === 'admins' ? 0 : -1}
            onClick={() => setActiveTab('admins')}
            onKeyDown={handleTabKeyDown}
          >
            <span>Admin Accounts</span>
            {adminsData && <span className="admin-tab-count">{adminsData.total}</span>}
          </button>
          <button
            ref={invitesTabRef}
            type="button"
            role="tab"
            id="tab-invitations"
            className="admin-tab"
            aria-selected={activeTab === 'invitations'}
            tabIndex={activeTab === 'invitations' ? 0 : -1}
            onClick={() => setActiveTab('invitations')}
            onKeyDown={handleTabKeyDown}
          >
            <span>Invitations</span>
            {invitesData && <span className="admin-tab-count">{invitesData.total}</span>}
          </button>
        </div>

        <div role="tabpanel" aria-labelledby="tab-admins" hidden={activeTab !== 'admins'}>
          <div className="admin-mgmt">
            <div className="admin-filters-panel">
              <form
                role="search"
                aria-label="Filter platform admins"
                className="admin-filters-form"
                onSubmit={handleSearchSubmit}
              >
                <div className="admin-filter-search">
                  <label className="field-label" htmlFor="admin-search-input">
                    Search admins
                  </label>
                  <input
                    id="admin-search-input"
                    name="search"
                    type="search"
                    className="text-control admin-search-input"
                    placeholder="Search by name, username, or email"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={searchDraft}
                    onChange={(event) => setSearchDraft(event.target.value)}
                  />
                </div>

                <div className="admin-filter-select-wrap">
                  <label className="field-label" htmlFor="admin-status-filter">
                    Status
                  </label>
                  <select
                    id="admin-status-filter"
                    className="admin-select"
                    value={statusFilter}
                    onChange={(event) => {
                      setStatusFilter(event.target.value as StatusFilter)
                      setAdminsPage(1)
                      setAdminsLoading(true)
                      setAdminsError(null)
                    }}
                  >
                    <option value="all">All statuses</option>
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>

                <label className="admin-checkbox-label">
                  <input
                    type="checkbox"
                    className="admin-checkbox"
                    checked={includeDeleted}
                    onChange={(event) => {
                      setIncludeDeleted(event.target.checked)
                      setAdminsPage(1)
                      setAdminsLoading(true)
                      setAdminsError(null)
                    }}
                  />
                  <span>Include deleted</span>
                </label>

                <div className="admin-filter-actions">
                  <button type="submit" className="kb-btn kb-btn-secondary">
                    <Search size={14} aria-hidden="true" />
                    <span>Search</span>
                  </button>
                  {hasAdminFilters && (
                    <button
                      type="button"
                      className="kb-btn kb-btn-ghost"
                      onClick={handleClearAdminFilters}
                    >
                      Reset
                    </button>
                  )}
                </div>
              </form>
            </div>

            {adminsLoading ? (
              <div className="platform-skeleton-panel" role="status" aria-busy="true">
                <span className="sr-only">Loading platform admins…</span>
                <div className="kb-skeleton platform-skeleton-line-sm" aria-hidden="true" />
                <div className="kb-skeleton platform-skeleton-row" aria-hidden="true" />
                <div className="kb-skeleton platform-skeleton-row" aria-hidden="true" />
              </div>
            ) : adminsError ? (
              <ErrorNotice message={adminsError} onRetry={triggerAdminsReload} />
            ) : !adminsData || adminsData.items.length === 0 ? (
              <EmptyState
                icon={<Users size={20} />}
                title={hasAdminFilters ? 'No matching platform admins' : 'No platform admins yet'}
                description={
                  hasAdminFilters
                    ? 'Try adjusting your search query or status filters.'
                    : 'Invite a platform Admin to help manage onboarding requests and organizations.'
                }
                action={
                  hasAdminFilters ? (
                    <button type="button" className="kb-btn kb-btn-secondary" onClick={handleClearAdminFilters}>
                      Reset filters
                    </button>
                  ) : (
                    <button type="button" className="kb-btn kb-btn-primary" onClick={() => setIsInviteOpen(true)}>
                      <MailPlus size={15} aria-hidden="true" />
                      <span>Invite Admin</span>
                    </button>
                  )
                }
              />
            ) : (
              <section className="platform-panel" aria-labelledby="admins-table-heading">
                <div className="platform-panel-header">
                  <div>
                    <h2 id="admins-table-heading" className="platform-panel-title">
                      Platform Admin Accounts
                    </h2>
                    <p className="platform-panel-subtitle">
                      Accounts with platform administration privileges
                    </p>
                  </div>
                  <span className="platform-panel-count">{adminsData.total} total</span>
                </div>

                <div
                  tabIndex={0}
                  role="region"
                  aria-labelledby="admins-table-heading"
                  className="kb-table-region"
                >
                  <table className="platform-table">
                    <caption>Platform administrator accounts</caption>
                    <thead>
                      <tr>
                        <th scope="col">Admin</th>
                        <th scope="col">Email</th>
                        <th scope="col">Status</th>
                        <th scope="col">Last sign in</th>
                        <th scope="col">Created</th>
                        <th scope="col">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {adminsData.items.map((admin) => {
                        const isDeleted = admin.deleted_at !== null
                        return (
                          <tr key={admin.id}>
                            <th scope="row" className="platform-primary-cell">
                              <span>{admin.full_name}</span>
                              <span className="platform-secondary-text">@{admin.username}</span>
                            </th>
                            <td data-label="Email">{admin.email}</td>
                            <td data-label="Status">
                              {isDeleted ? (
                                <StatusBadge label="Deleted" tone="danger" />
                              ) : admin.is_active ? (
                                <StatusBadge label="Active" tone="success" />
                              ) : (
                                <StatusBadge label="Inactive" tone="warning" />
                              )}
                            </td>
                            <td data-label="Last sign in">
                              {admin.last_login_at ? formatDashboardDate(admin.last_login_at) : 'Never'}
                            </td>
                            <td data-label="Created">{formatDashboardDate(admin.created_at)}</td>
                            <td data-label="Actions">
                              <div className="admin-row-actions">
                                <button
                                  type="button"
                                  className="kb-btn kb-btn-secondary kb-btn-sm"
                                  aria-label={`View details for ${admin.full_name}`}
                                  onClick={() => setDetailAdminId(admin.id)}
                                >
                                  <Eye size={14} aria-hidden="true" />
                                  <span>View</span>
                                </button>
                                {!isDeleted && (
                                  <>
                                    <button
                                      type="button"
                                      className="kb-btn kb-btn-secondary kb-btn-sm"
                                      aria-label={`${admin.is_active ? 'Deactivate' : 'Activate'} ${admin.full_name}`}
                                      onClick={() => {
                                        setActionDialogError(null)
                                        setPendingAction({
                                          type: 'toggle-status',
                                          admin,
                                          nextActive: !admin.is_active,
                                        })
                                      }}
                                    >
                                      {admin.is_active ? (
                                        <>
                                          <UserMinus size={14} aria-hidden="true" />
                                          <span>Deactivate</span>
                                        </>
                                      ) : (
                                        <>
                                          <UserCheck size={14} aria-hidden="true" />
                                          <span>Activate</span>
                                        </>
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      className="kb-btn kb-btn-danger-outline kb-btn-sm"
                                      aria-label={`Remove ${admin.full_name}`}
                                      onClick={() => {
                                        setActionDialogError(null)
                                        setPendingAction({ type: 'soft-delete', admin })
                                      }}
                                    >
                                      <Trash2 size={14} aria-hidden="true" />
                                      <span>Remove</span>
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>

                <Pagination
                  page={adminsData.page}
                  pageSize={adminsData.page_size}
                  total={adminsData.total}
                  itemLabel="admins"
                  disabled={adminsLoading}
                  onPageChange={(nextPage) => {
                    setAdminsLoading(true)
                    setAdminsPage(nextPage)
                  }}
                />
              </section>
            )}
          </div>
        </div>

        <div role="tabpanel" aria-labelledby="tab-invitations" hidden={activeTab !== 'invitations'}>
          <div className="admin-mgmt">
            <div className="admin-filters-panel">
              <div className="admin-filters-form">
                <div className="admin-filter-select-wrap">
                  <label className="field-label" htmlFor="invite-status-filter">
                    Invitation status
                  </label>
                  <select
                    id="invite-status-filter"
                    className="admin-select"
                    value={inviteStatusFilter}
                    onChange={(event) => {
                      setInviteStatusFilter(event.target.value as InviteStatusFilter)
                      setInvitesPage(1)
                      setInvitesLoading(true)
                      setInvitesError(null)
                    }}
                  >
                    <option value="all">All statuses</option>
                    <option value="pending">Pending</option>
                    <option value="used">Used</option>
                    <option value="revoked">Revoked</option>
                    <option value="expired">Expired</option>
                  </select>
                </div>

                {inviteStatusFilter !== 'all' && (
                  <button
                    type="button"
                    className="kb-btn kb-btn-ghost"
                    onClick={() => {
                      setInviteStatusFilter('all')
                      setInvitesPage(1)
                      setInvitesLoading(true)
                      setInvitesError(null)
                    }}
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            {invitesLoading ? (
              <div className="platform-skeleton-panel" role="status" aria-busy="true">
                <span className="sr-only">Loading admin invitations…</span>
                <div className="kb-skeleton platform-skeleton-line-sm" aria-hidden="true" />
                <div className="kb-skeleton platform-skeleton-row" aria-hidden="true" />
                <div className="kb-skeleton platform-skeleton-row" aria-hidden="true" />
              </div>
            ) : invitesError ? (
              <ErrorNotice message={invitesError} onRetry={triggerInvitesReload} />
            ) : !invitesData || invitesData.items.length === 0 ? (
              <EmptyState
                icon={<MailPlus size={20} />}
                title={inviteStatusFilter !== 'all' ? 'No matching invitations' : 'No admin invitations yet'}
                description={
                  inviteStatusFilter !== 'all'
                    ? 'No invitations match the selected status filter.'
                    : 'Send an Admin invitation to onboard a new platform administrator.'
                }
                action={
                  <button type="button" className="kb-btn kb-btn-primary" onClick={() => setIsInviteOpen(true)}>
                    <MailPlus size={15} aria-hidden="true" />
                    <span>Invite Admin</span>
                  </button>
                }
              />
            ) : (
              <section className="platform-panel" aria-labelledby="invitations-table-heading">
                <div className="platform-panel-header">
                  <div>
                    <h2 id="invitations-table-heading" className="platform-panel-title">
                      Admin Invitations
                    </h2>
                    <p className="platform-panel-subtitle">
                      One-time activation links sent to invited platform administrators
                    </p>
                  </div>
                  <span className="platform-panel-count">{invitesData.total} total</span>
                </div>

                <div
                  tabIndex={0}
                  role="region"
                  aria-labelledby="invitations-table-heading"
                  className="kb-table-region"
                >
                  <table className="platform-table">
                    <caption>Platform admin invitations</caption>
                    <thead>
                      <tr>
                        <th scope="col">Email</th>
                        <th scope="col">Status</th>
                        <th scope="col">Sent</th>
                        <th scope="col">Expires</th>
                        <th scope="col">Updated</th>
                        <th scope="col">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {invitesData.items.map((invitation) => {
                        const badge = invitationBadge(invitation.status)
                        const updatedText = invitation.used_at
                          ? `Used ${formatDashboardDate(invitation.used_at)}`
                          : invitation.revoked_at
                            ? `Revoked ${formatDashboardDate(invitation.revoked_at)}`
                            : '—'
                        return (
                          <tr key={invitation.id}>
                            <th scope="row" className="platform-primary-cell">
                              {invitation.email}
                            </th>
                            <td data-label="Status">
                              <StatusBadge label={badge.label} tone={badge.tone} />
                            </td>
                            <td data-label="Sent">{formatDashboardDate(invitation.created_at)}</td>
                            <td data-label="Expires">{formatDashboardDate(invitation.expires_at)}</td>
                            <td data-label="Updated">{updatedText}</td>
                            <td data-label="Actions">
                              <div className="admin-row-actions">
                                {invitation.status !== 'used' && (
                                  <button
                                    type="button"
                                    className="kb-btn kb-btn-secondary kb-btn-sm"
                                    aria-label={`Resend invitation to ${invitation.email}`}
                                    onClick={() => {
                                      setActionDialogError(null)
                                      setPendingAction({ type: 'resend-invite', invitation })
                                    }}
                                  >
                                    <RotateCw size={14} aria-hidden="true" />
                                    <span>Resend</span>
                                  </button>
                                )}
                                {invitation.status === 'pending' && (
                                  <button
                                    type="button"
                                    className="kb-btn kb-btn-danger-outline kb-btn-sm"
                                    aria-label={`Revoke invitation for ${invitation.email}`}
                                    onClick={() => {
                                      setActionDialogError(null)
                                      setPendingAction({ type: 'revoke-invite', invitation })
                                    }}
                                  >
                                    <Trash2 size={14} aria-hidden="true" />
                                    <span>Revoke</span>
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>

                <Pagination
                  page={invitesData.page}
                  pageSize={invitesData.page_size}
                  total={invitesData.total}
                  itemLabel="invitations"
                  disabled={invitesLoading}
                  onPageChange={(nextPage) => {
                    setInvitesLoading(true)
                    setInvitesPage(nextPage)
                  }}
                />
              </section>
            )}
          </div>
        </div>

        <InviteAdminDialog
          open={isInviteOpen}
          accessToken={accessToken}
          onClose={() => setIsInviteOpen(false)}
          onSessionExpired={onSessionExpired}
          onInvited={(invitation) => {
            setIsInviteOpen(false)
            setActiveTab('invitations')
            setInvitesPage(1)
            triggerInvitesReload()
            setFeedback({
              tone: 'success',
              message: `Invitation sent to ${invitation.email}.`,
            })
          }}
        />

        {detailAdminId && (
          <AdminDetailDialog
            key={detailAdminId}
            adminId={detailAdminId}
            includeDeleted={includeDeleted}
            accessToken={accessToken}
            onClose={() => setDetailAdminId(null)}
            onSessionExpired={onSessionExpired}
          />
        )}

        {confirmDialogProps && (
          <ConfirmDialog
            open={pendingAction !== null}
            title={confirmDialogProps.title}
            description={confirmDialogProps.description}
            confirmLabel={confirmDialogProps.confirmLabel}
            tone={confirmDialogProps.tone}
            isPending={isActionPending}
            errorMessage={actionDialogError}
            onConfirm={handleConfirmAction}
            onCancel={() => {
              if (!isActionPending) {
                setPendingAction(null)
                setActionDialogError(null)
              }
            }}
          />
        )}
      </div>
    </PlatformLayout>
  )
}

export default AdminManagementPage
