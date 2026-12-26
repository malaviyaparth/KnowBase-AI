import { useEffect, useState, type FormEvent } from 'react'
import { ClipboardList, Eye, RefreshCw, Search } from 'lucide-react'
import type { LoginUser } from '../../api/auth.js'
import { isUnauthorizedError, normalizeApiError } from '../../api/errors.js'
import { PageHeader } from '../../components/ui/PageHeader.js'
import { Pagination } from '../../components/ui/Pagination.js'
import { EmptyState, ErrorNotice } from '../../components/ui/StateNotice.js'
import { StatusBadge } from '../../components/ui/StatusBadge.js'
import {
  getCompanyRequestStatusMeta,
  listCompanyRequests,
  type CompanyRequestItem,
  type CompanyRequestStatus,
  type PaginatedResponse,
} from '../../features/company-requests/api.js'
import { formatDashboardDate } from '../../features/platform/formatters.js'
import '../../features/platform/PlatformDashboard.css'
import { PlatformLayout, type PlatformRole } from '../../layouts/PlatformLayout.js'

type RegistrationRequestsPageProps = {
  accessToken: string
  user: LoginUser
  onLogout: () => void
  onSessionExpired: () => void
}

type StatusFilter = 'all' | CompanyRequestStatus

const PAGE_SIZE = 20

function formatDocumentNamesPreview(request: CompanyRequestItem): string {
  if (request.documents.length === 0) return 'No documents'
  const preview = request.documents
    .slice(0, 2)
    .map((doc) => doc.original_name)
    .join(', ')
  const extraCount = request.documents.length - 2
  return extraCount > 0 ? `${preview} +${extraCount} more` : preview
}

export default function RegistrationRequestsPage({
  accessToken,
  user,
  onLogout,
  onSessionExpired,
}: RegistrationRequestsPageProps) {
  const platformRole: PlatformRole = user.role === 'SuperAdmin' ? 'SuperAdmin' : 'Admin'

  const [searchDraft, setSearchDraft] = useState('')
  const [searchTerm, setSearchTerm] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [page, setPage] = useState(1)
  const [data, setData] = useState<PaginatedResponse<CompanyRequestItem> | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    document.title = 'Registration Requests · KnowBase AI'
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    let active = true

    listCompanyRequests(
      accessToken,
      {
        status: statusFilter === 'all' ? undefined : statusFilter,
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
          normalizeApiError(error, 'We couldn’t load company registration requests.').message,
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
    setIsLoading(true)
    setErrorMessage(null)
    setPage(1)
    setSearchTerm(searchDraft.trim())
  }

  const handleStatusChange = (nextStatus: StatusFilter) => {
    setIsLoading(true)
    setErrorMessage(null)
    setPage(1)
    setStatusFilter(nextStatus)
  }

  const handleClearFilters = () => {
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

  const hasActiveFilters = Boolean(searchTerm) || statusFilter !== 'all'
  const items = data?.items ?? []

  return (
    <PlatformLayout role={platformRole} userFullName={user.full_name} onLogout={onLogout}>
      <div className="platform-dashboard">
        <PageHeader
          eyebrow="Onboarding queue"
          title="Registration Requests"
          description="Monitor incoming company onboarding requests by review status and applicant contact details."
          actions={(
            <button
              type="button"
              className="kb-btn kb-btn-secondary"
              onClick={triggerReload}
              disabled={isLoading}
            >
              <RefreshCw size={15} aria-hidden="true" />
              <span>{isLoading ? 'Refreshing…' : 'Refresh'}</span>
            </button>
          )}
        />

        <div className="kb-filters-panel">
          <form
            className="kb-filters-form"
            role="search"
            aria-label="Filter company registration requests"
            onSubmit={handleSearchSubmit}
          >
            <div className="kb-filter-search">
              <label className="kb-filter-label" htmlFor="requests-search">
                Search
              </label>
              <input
                id="requests-search"
                type="search"
                className="kb-control"
                placeholder="Company name, owner, or email"
                value={searchDraft}
                onChange={(event) => setSearchDraft(event.target.value)}
              />
            </div>

            <div className="kb-filter-select-wrap">
              <label className="kb-filter-label" htmlFor="requests-status">
                Status
              </label>
              <select
                id="requests-status"
                className="kb-control"
                value={statusFilter}
                onChange={(event) => handleStatusChange(event.target.value as StatusFilter)}
              >
                <option value="all">All statuses</option>
                <option value="pending">Pending</option>
                <option value="approved">Approved</option>
                <option value="activated">Activated</option>
                <option value="rejected">Rejected</option>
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
            <span className="kb-visually-hidden">Loading registration requests…</span>
            <div className="kb-skeleton platform-skeleton-line-sm" aria-hidden="true" />
            <div className="kb-skeleton platform-skeleton-row" aria-hidden="true" />
            <div className="kb-skeleton platform-skeleton-row" aria-hidden="true" />
            <div className="kb-skeleton platform-skeleton-row" aria-hidden="true" />
          </div>
        ) : !errorMessage && items.length === 0 ? (
          <EmptyState
            icon={<ClipboardList size={20} />}
            title={
              hasActiveFilters
                ? 'No matching registration requests'
                : 'No registration requests yet'
            }
            description={
              hasActiveFilters
                ? 'Try adjusting your search terms or clearing the status filter.'
                : 'Submitted company onboarding requests will appear here for review.'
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
          <section className="platform-panel" aria-labelledby="requests-table-heading">
            <div className="platform-panel-header">
              <div>
                <h2 id="requests-table-heading" className="platform-panel-title">
                  Company Onboarding Queue
                </h2>
                <p className="platform-panel-subtitle">
                  Newest submissions first
                </p>
              </div>
              <span className="platform-panel-count">
                {data.total.toLocaleString('en-US')} total
              </span>
            </div>

            <div
              tabIndex={0}
              role="region"
              aria-labelledby="requests-table-heading"
              className="kb-table-region"
            >
              <table className="platform-table">
                <caption>Company registration requests queue</caption>
                <thead>
                  <tr>
                    <th scope="col">Company</th>
                    <th scope="col">Owner & Contact</th>
                    <th scope="col">Documents</th>
                    <th scope="col">Status</th>
                    <th scope="col">Submitted</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((request) => {
                    const statusMeta = getCompanyRequestStatusMeta(request.status)
                    return (
                      <tr key={request.id}>
                        <th scope="row" className="platform-primary-cell">
                          <span>{request.company_name}</span>
                          {request.phone && (
                            <span className="platform-secondary-text">{request.phone}</span>
                          )}
                        </th>
                        <td data-label="Owner & Contact">
                          <span>{request.owner_name}</span>
                          <span className="platform-secondary-text">{request.email}</span>
                        </td>
                        <td data-label="Documents">
                          <span>
                            {request.documents.length}{' '}
                            {request.documents.length === 1 ? 'PDF' : 'PDFs'}
                          </span>
                          <span className="platform-secondary-text">
                            {formatDocumentNamesPreview(request)}
                          </span>
                        </td>
                        <td data-label="Status">
                          <StatusBadge label={statusMeta.label} tone={statusMeta.tone} />
                          {request.reviewed_at && (
                            <span className="platform-secondary-text">
                              Reviewed {formatDashboardDate(request.reviewed_at)}
                            </span>
                          )}
                        </td>
                        <td data-label="Submitted">
                          {formatDashboardDate(request.created_at)}
                        </td>
                        <td data-label="Actions">
                          <div className="kb-row-actions">
                            <button
                              type="button"
                              className="kb-btn kb-btn-secondary kb-btn-sm"
                              aria-disabled="true"
                              title="Detailed review and approval actions are in Module 12"
                              onClick={(event) => event.preventDefault()}
                            >
                              <Eye size={14} aria-hidden="true" />
                              <span>Review</span>
                              <span className="kb-upcoming-pill">Module 12</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <Pagination
              page={data.page}
              pageSize={data.page_size}
              total={data.total}
              disabled={isLoading}
              itemLabel="requests"
              onPageChange={handlePageChange}
            />
          </section>
        ) : null}
      </div>
    </PlatformLayout>
  )
}
