import { useEffect, useState, type FormEvent } from 'react'
import { Building2, CheckCircle2, RefreshCw, Search, XCircle } from 'lucide-react'
import type { LoginUser } from '../../api/auth.js'
import { isUnauthorizedError, normalizeApiError } from '../../api/errors.js'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.js'
import { PageHeader } from '../../components/ui/PageHeader.js'
import { Pagination } from '../../components/ui/Pagination.js'
import { EmptyState, ErrorNotice } from '../../components/ui/StateNotice.js'
import { StatusBadge } from '../../components/ui/StatusBadge.js'
import {
  listOrganizations,
  setOrganizationStatus,
  type OrganizationListItem,
  type PaginatedResponse,
} from '../../features/organizations/api.js'
import { formatDashboardDate } from '../../features/platform/formatters.js'
import '../../features/platform/PlatformDashboard.css'
import { PlatformLayout, type PlatformRole } from '../../layouts/PlatformLayout.js'

type OrganizationManagementPageProps = {
  accessToken: string
  user: LoginUser
  onLogout: () => void
  onSessionExpired: () => void
}

type StatusFilter = 'all' | 'active' | 'inactive'

type PendingStatusChange = {
  organization: OrganizationListItem
  nextActive: boolean
}

const PAGE_SIZE = 20

export default function OrganizationManagementPage({
  accessToken,
  user,
  onLogout,
  onSessionExpired,
}: OrganizationManagementPageProps) {
  const platformRole: PlatformRole = user.role === 'SuperAdmin' ? 'SuperAdmin' : 'Admin'

  const [searchDraft, setSearchDraft] = useState('')
  const [searchTerm, setSearchTerm] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [page, setPage] = useState(1)
  const [data, setData] = useState<PaginatedResponse<OrganizationListItem> | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  const [pendingAction, setPendingAction] = useState<PendingStatusChange | null>(null)
  const [isActionPending, setIsActionPending] = useState(false)
  const [actionDialogError, setActionDialogError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'danger'; message: string } | null>(
    null,
  )

  useEffect(() => {
    document.title = 'Organizations · KnowBase AI'
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    let active = true

    listOrganizations(
      accessToken,
      {
        is_active: statusFilter === 'all' ? undefined : statusFilter === 'active',
        search: searchTerm || undefined,
        page,
        page_size: PAGE_SIZE,
      },
      controller.signal,
    )
      .then((response) => {
        if (!active) return
        setData(response)
        setErrorMessage(null)
      })
      .catch((error: unknown) => {
        if (!active || controller.signal.aborted) return
        if (isUnauthorizedError(error)) {
          onSessionExpired()
          return
        }
        setErrorMessage(
          normalizeApiError(error, 'We couldn’t load registered organizations.').message,
        )
      })
      .finally(() => {
        if (active) setIsLoading(false)
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [accessToken, onSessionExpired, page, reloadKey, searchTerm, statusFilter])

  const triggerReload = () => {
    setIsLoading(true)
    setErrorMessage(null)
    setReloadKey((key) => key + 1)
  }

  const handleSearchSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setFeedback(null)
    setIsLoading(true)
    setErrorMessage(null)
    setPage(1)
    setSearchTerm(searchDraft.trim())
  }

  const handleStatusFilterChange = (nextStatus: StatusFilter) => {
    setFeedback(null)
    setIsLoading(true)
    setErrorMessage(null)
    setPage(1)
    setStatusFilter(nextStatus)
  }

  const handleClearFilters = () => {
    setFeedback(null)
    setIsLoading(true)
    setErrorMessage(null)
    setSearchDraft('')
    setSearchTerm('')
    setStatusFilter('all')
    setPage(1)
  }

  const handlePageChange = (nextPage: number) => {
    setIsLoading(true)
    setErrorMessage(null)
    setPage(nextPage)
  }

  const handleConfirmStatusChange = async () => {
    if (!pendingAction || isActionPending) return

    setIsActionPending(true)
    setActionDialogError(null)
    try {
      const updated = await setOrganizationStatus(
        accessToken,
        pendingAction.organization.id,
        pendingAction.nextActive,
      )
      setPendingAction(null)
      setFeedback({
        tone: 'success',
        message: `${updated.name} has been ${updated.is_active ? 'activated' : 'deactivated'}.`,
      })

      const remainingOnPage = (data?.items.length ?? 1) - 1
      if (statusFilter !== 'all' && remainingOnPage === 0 && page > 1) {
        setIsLoading(true)
        setPage((current) => current - 1)
      } else {
        triggerReload()
      }
    } catch (error) {
      if (isUnauthorizedError(error)) {
        setPendingAction(null)
        onSessionExpired()
        return
      }
      const normalized = normalizeApiError(
        error,
        'Unable to update organization status. Please try again.',
      )
      setActionDialogError(normalized.detail ?? normalized.message)
    } finally {
      setIsActionPending(false)
    }
  }

  const hasActiveFilters = Boolean(searchTerm) || statusFilter !== 'all'
  const items = data?.items ?? []

  return (
    <PlatformLayout role={platformRole} userFullName={user.full_name} onLogout={onLogout}>
      <div className="platform-dashboard">
        <PageHeader
          eyebrow="Platform directory"
          title="Organizations"
          description="View approved organizations across KnowBase AI and manage workspace active status."
          actions={(
            <button
              type="button"
              className="kb-btn kb-btn-secondary"
              onClick={() => {
                setFeedback(null)
                triggerReload()
              }}
              disabled={isLoading || isActionPending}
            >
              <RefreshCw size={15} aria-hidden="true" />
              <span>{isLoading ? 'Refreshing…' : 'Refresh'}</span>
            </button>
          )}
        />

        {feedback && (
          <ErrorNotice
            message={feedback.message}
            tone={feedback.tone}
            onDismiss={() => setFeedback(null)}
          />
        )}

        <div className="kb-filters-panel">
          <form
            className="kb-filters-form"
            role="search"
            aria-label="Search and filter organizations"
            onSubmit={handleSearchSubmit}
          >
            <div className="kb-filter-search">
              <label className="kb-filter-label" htmlFor="organizations-search">
                Search
              </label>
              <input
                id="organizations-search"
                type="search"
                className="kb-control"
                placeholder="Organization name or code"
                value={searchDraft}
                onChange={(event) => setSearchDraft(event.target.value)}
              />
            </div>

            <div className="kb-filter-select-wrap">
              <label className="kb-filter-label" htmlFor="organizations-status">
                Status
              </label>
              <select
                id="organizations-status"
                className="kb-control"
                value={statusFilter}
                onChange={(event) => handleStatusFilterChange(event.target.value as StatusFilter)}
              >
                <option value="all">All statuses</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>

            <div className="kb-filter-actions">
              <button className="kb-btn kb-btn-primary" type="submit" disabled={isLoading}>
                <Search size={15} aria-hidden="true" />
                <span>Search</span>
              </button>
              {hasActiveFilters && (
                <button
                  className="kb-btn kb-btn-ghost"
                  type="button"
                  onClick={handleClearFilters}
                  disabled={isLoading}
                >
                  Clear filters
                </button>
              )}
            </div>
          </form>
        </div>

        {errorMessage && (
          <ErrorNotice
            message={errorMessage}
            tone="danger"
            onRetry={triggerReload}
          />
        )}

        {isLoading && !data && !errorMessage ? (
          <div className="platform-skeleton-panel" role="status" aria-busy="true">
            <span className="kb-visually-hidden">Loading organizations…</span>
            <div className="kb-skeleton platform-skeleton-line-sm" aria-hidden="true" />
            <div className="kb-skeleton platform-skeleton-row" aria-hidden="true" />
            <div className="kb-skeleton platform-skeleton-row" aria-hidden="true" />
            <div className="kb-skeleton platform-skeleton-row" aria-hidden="true" />
          </div>
        ) : !errorMessage && items.length === 0 ? (
          <EmptyState
            icon={<Building2 size={20} />}
            title={
              hasActiveFilters
                ? 'No matching organizations'
                : 'No organizations yet'
            }
            description={
              hasActiveFilters
                ? 'Try clearing your search terms or switching the status filter.'
                : 'Organizations are created after an approved registration request completes owner activation.'
            }
            action={
              hasActiveFilters ? (
                <button
                  type="button"
                  className="kb-btn kb-btn-secondary"
                  onClick={handleClearFilters}
                >
                  Clear filters
                </button>
              ) : undefined
            }
          />
        ) : data && items.length > 0 ? (
          <section className="platform-panel" aria-labelledby="organizations-table-heading">
            <div className="platform-panel-header">
              <div>
                <h2 id="organizations-table-heading" className="platform-panel-title">
                  Registered Organizations
                </h2>
                <p className="platform-panel-subtitle">
                  Newest organizations first
                </p>
              </div>
              <span className="platform-panel-count">
                {data.total.toLocaleString('en-US')} total
              </span>
            </div>

            <div
              tabIndex={0}
              role="region"
              aria-labelledby="organizations-table-heading"
              className="kb-table-region"
            >
              <table className="platform-table">
                <caption>Registered organizations directory</caption>
                <thead>
                  <tr>
                    <th scope="col">Organization</th>
                    <th scope="col">Code</th>
                    <th scope="col">Status</th>
                    <th scope="col">Created</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((org) => (
                    <tr key={org.id}>
                      <th scope="row" className="platform-primary-cell">
                        <span>{org.name}</span>
                        {org.description && (
                          <span className="platform-secondary-text">{org.description}</span>
                        )}
                      </th>
                      <td data-label="Code">
                        <code className="platform-code">{org.code}</code>
                      </td>
                      <td data-label="Status">
                        <StatusBadge
                          label={org.is_active ? 'Active' : 'Inactive'}
                          tone={org.is_active ? 'success' : 'neutral'}
                        />
                      </td>
                      <td data-label="Created">
                        <span>{formatDashboardDate(org.created_at)}</span>
                        <span className="platform-secondary-text">
                          Updated {formatDashboardDate(org.updated_at)}
                        </span>
                      </td>
                      <td data-label="Actions">
                        <div className="kb-row-actions">
                          {org.is_active ? (
                            <button
                              type="button"
                              className="kb-btn kb-btn-danger-outline kb-btn-sm"
                              onClick={() => {
                                setActionDialogError(null)
                                setPendingAction({ organization: org, nextActive: false })
                              }}
                              aria-label={`Deactivate ${org.name}`}
                            >
                              <XCircle size={14} aria-hidden="true" />
                              <span>Deactivate</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="kb-btn kb-btn-secondary kb-btn-sm"
                              onClick={() => {
                                setActionDialogError(null)
                                setPendingAction({ organization: org, nextActive: true })
                              }}
                              aria-label={`Activate ${org.name}`}
                            >
                              <CheckCircle2 size={14} aria-hidden="true" />
                              <span>Activate</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <Pagination
              page={data.page}
              pageSize={data.page_size}
              total={data.total}
              disabled={isLoading || isActionPending}
              itemLabel="organizations"
              onPageChange={handlePageChange}
            />
          </section>
        ) : null}

        <ConfirmDialog
          open={pendingAction !== null}
          title={
            pendingAction?.nextActive
              ? 'Activate organization?'
              : 'Deactivate organization?'
          }
          description={
            pendingAction?.nextActive
              ? `Re-activating ${pendingAction.organization.name} restores organization access for its active members.`
              : `Deactivating ${pendingAction?.organization.name ?? ''} disables workspace access for its members until re-activated.`
          }
          confirmLabel={pendingAction?.nextActive ? 'Activate organization' : 'Deactivate organization'}
          tone={pendingAction?.nextActive ? 'primary' : 'danger'}
          isPending={isActionPending}
          errorMessage={actionDialogError}
          onConfirm={handleConfirmStatusChange}
          onCancel={() => {
            if (isActionPending) return
            setPendingAction(null)
            setActionDialogError(null)
          }}
        />
      </div>
    </PlatformLayout>
  )
}
