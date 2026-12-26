import { useEffect, useState } from 'react'
import { Building2, CheckCircle2, ClipboardList, LoaderCircle, RefreshCw, Users } from 'lucide-react'
import type { LoginUser } from '../../api/auth.js'
import { PageHeader } from '../../components/ui/PageHeader.js'
import { EmptyState, ErrorNotice } from '../../components/ui/StateNotice.js'
import { StatusBadge } from '../../components/ui/StatusBadge.js'
import {
  DashboardAccessError,
  fetchSuperAdminDashboard,
  type SuperAdminDashboardData,
} from '../../features/platform/api.js'
import { PlatformLayout } from '../../layouts/PlatformLayout.js'
import './SuperAdminDashboardPage.css'

type SuperAdminDashboardPageProps = {
  accessToken: string
  user: LoginUser
  onLogout: () => void
  onSessionExpired: () => void
}

function formatDate(value: string): string {
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return '—'
  return new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' }).format(parsed)
}

function formatCount(value: number | null): string {
  return value === null ? '—' : value.toLocaleString('en-US')
}

function SuperAdminDashboardPage({
  accessToken,
  user,
  onLogout,
  onSessionExpired,
}: SuperAdminDashboardPageProps) {
  const [data, setData] = useState<SuperAdminDashboardData | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [error, setError] = useState<{ kind: 'forbidden' | 'failed'; message: string } | null>(null)
  const [refreshCount, setRefreshCount] = useState(0)

  useEffect(() => {
    document.title = 'SuperAdmin Dashboard · KnowBase AI'
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    let active = true

    fetchSuperAdminDashboard(accessToken, controller.signal)
      .then((result) => {
        if (!active) return
        setData(result)
        setError(null)
      })
      .catch((err: unknown) => {
        if (!active || controller.signal.aborted) return
        if (err instanceof DashboardAccessError) {
          if (err.kind === 'unauthorized') {
            onSessionExpired()
            return
          }
          setError({
            kind: err.kind === 'forbidden' ? 'forbidden' : 'failed',
            message: err.message,
          })
          return
        }
        setError({
          kind: 'failed',
          message: 'We couldn’t load the SuperAdmin dashboard. Please try again.',
        })
      })
      .finally(() => {
        if (!active) return
        setIsLoading(false)
        setIsRefreshing(false)
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [accessToken, onSessionExpired, refreshCount])

  const handleRefresh = () => {
    if (isLoading || isRefreshing) return
    if (data) {
      setIsRefreshing(true)
    } else {
      setIsLoading(true)
    }
    setError(null)
    setRefreshCount((count) => count + 1)
  }

  return (
    <PlatformLayout role="SuperAdmin" userFullName={user.full_name} onLogout={onLogout}>
      <div className="sa-dashboard">
        <PageHeader
          eyebrow="Platform overview"
          title="SuperAdmin Dashboard"
          description="Monitor organizations, incoming company registration requests, and platform administrator accounts."
          actions={(
            <button
              type="button"
              className="kb-btn kb-btn-secondary"
              onClick={handleRefresh}
              disabled={isLoading || isRefreshing}
            >
              {isRefreshing
                ? <><LoaderCircle size={15} className="loading-icon" aria-hidden="true" /><span>Refreshing…</span></>
                : <><RefreshCw size={15} aria-hidden="true" /><span>Refresh</span></>}
            </button>
          )}
        />

        {isLoading ? (
          <div aria-busy="true" aria-label="Loading SuperAdmin dashboard">
            <div className="sa-metrics-grid" role="status">
              <span className="sr-only">Loading platform overview…</span>
              {[1, 2, 3, 4].map((index) => (
                <div className="sa-skeleton-card" key={index} aria-hidden="true">
                  <div className="kb-skeleton sa-skeleton-line-sm" />
                  <div className="kb-skeleton sa-skeleton-line-lg" />
                  <div className="kb-skeleton sa-skeleton-line-md" />
                </div>
              ))}
            </div>
            <div className="sa-panels-grid" style={{ marginTop: '24px' }} aria-hidden="true">
              {[1, 2].map((index) => (
                <div className="sa-skeleton-panel" key={index}>
                  <div className="kb-skeleton sa-skeleton-line-sm" />
                  <div className="kb-skeleton sa-skeleton-row" />
                  <div className="kb-skeleton sa-skeleton-row" />
                </div>
              ))}
            </div>
          </div>
        ) : error ? (
          <ErrorNotice
            message={error.message}
            onRetry={error.kind === 'failed' ? handleRefresh : undefined}
          />
        ) : data ? (
          <>
            {data.partialErrorMessage && (
              <ErrorNotice
                tone="warning"
                message={data.partialErrorMessage}
                onRetry={handleRefresh}
                retryLabel="Retry"
              />
            )}

            <section aria-labelledby="platform-metrics-heading">
              <h2 id="platform-metrics-heading" className="sr-only">
                Platform statistics
              </h2>
              <div className="sa-metrics-grid">
                <article className="sa-metric-card">
                  <div className="sa-metric-top">
                    <h3 className="sa-metric-label">Organizations</h3>
                    <span className="sa-metric-icon" aria-hidden="true">
                      <Building2 size={17} />
                    </span>
                  </div>
                  <p className="sa-metric-value">{formatCount(data.metrics.totalOrganizations)}</p>
                  <p className="sa-metric-meta">
                    {formatCount(data.metrics.activeOrganizations)} active organizations
                  </p>
                </article>

                <article className="sa-metric-card">
                  <div className="sa-metric-top">
                    <h3 className="sa-metric-label">Pending Requests</h3>
                    <span className="sa-metric-icon" aria-hidden="true">
                      <ClipboardList size={17} />
                    </span>
                  </div>
                  <p className="sa-metric-value">{formatCount(data.metrics.pendingCompanyRequests)}</p>
                  <p className="sa-metric-meta">Company applications awaiting review</p>
                </article>

                <article className="sa-metric-card">
                  <div className="sa-metric-top">
                    <h3 className="sa-metric-label">Approved Requests</h3>
                    <span className="sa-metric-icon" aria-hidden="true">
                      <CheckCircle2 size={17} />
                    </span>
                  </div>
                  <p className="sa-metric-value">{formatCount(data.metrics.approvedCompanyRequests)}</p>
                  <p className="sa-metric-meta">Awaiting owner account activation</p>
                </article>

                <article className="sa-metric-card">
                  <div className="sa-metric-top">
                    <h3 className="sa-metric-label">Platform Admins</h3>
                    <span className="sa-metric-icon" aria-hidden="true">
                      <Users size={17} />
                    </span>
                  </div>
                  <p className="sa-metric-value">{formatCount(data.metrics.totalAdmins)}</p>
                  <p className="sa-metric-meta">
                    {formatCount(data.metrics.activeAdmins)} active · {formatCount(data.metrics.pendingAdminInvitations)} pending invites
                  </p>
                </article>
              </div>
            </section>

            <div className="sa-panels-grid">
              <section className="sa-panel" aria-labelledby="pending-requests-heading">
                <div className="sa-panel-header">
                  <div>
                    <h2 id="pending-requests-heading" className="sa-panel-title">
                      Recent Pending Requests
                    </h2>
                    <p className="sa-panel-subtitle">
                      Latest company onboarding submissions awaiting review
                    </p>
                  </div>
                  <span className="sa-panel-count">
                    {formatCount(data.metrics.pendingCompanyRequests)} total
                  </span>
                </div>

                {data.recentPendingRequests.length === 0 ? (
                  <div className="sa-panel-body-padded">
                    <EmptyState
                      icon={<ClipboardList size={20} />}
                      title="No pending registration requests"
                      description="Incoming company onboarding requests awaiting review will appear here."
                    />
                  </div>
                ) : (
                  <div
                    tabIndex={0}
                    role="region"
                    aria-labelledby="pending-requests-heading"
                    className="kb-table-region"
                  >
                    <table className="sa-table">
                      <caption>Recent pending company registration requests</caption>
                      <thead>
                        <tr>
                          <th scope="col">Company</th>
                          <th scope="col">Applicant</th>
                          <th scope="col">Documents</th>
                          <th scope="col">Status</th>
                          <th scope="col">Submitted</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.recentPendingRequests.map((request) => (
                          <tr key={request.id}>
                            <th scope="row" className="sa-primary-cell">
                              {request.company_name}
                            </th>
                            <td data-label="Applicant">
                              <span>{request.owner_name}</span>
                              <span className="sa-secondary-text">{request.email}</span>
                            </td>
                            <td data-label="Documents">
                              {request.documents.length} {request.documents.length === 1 ? 'PDF' : 'PDFs'}
                            </td>
                            <td data-label="Status">
                              <StatusBadge label="Pending" tone="warning" />
                            </td>
                            <td data-label="Submitted">{formatDate(request.created_at)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="sa-panel" aria-labelledby="recent-organizations-heading">
                <div className="sa-panel-header">
                  <div>
                    <h2 id="recent-organizations-heading" className="sa-panel-title">
                      Recent Organizations
                    </h2>
                    <p className="sa-panel-subtitle">
                      Most recently provisioned tenant workspaces
                    </p>
                  </div>
                  <span className="sa-panel-count">
                    {formatCount(data.metrics.totalOrganizations)} total
                  </span>
                </div>

                {data.recentOrganizations.length === 0 ? (
                  <div className="sa-panel-body-padded">
                    <EmptyState
                      icon={<Building2 size={20} />}
                      title="No organizations provisioned"
                      description="Approved organizations appear here once a company owner completes activation."
                    />
                  </div>
                ) : (
                  <div
                    tabIndex={0}
                    role="region"
                    aria-labelledby="recent-organizations-heading"
                    className="kb-table-region"
                  >
                    <table className="sa-table">
                      <caption>Recently provisioned organizations</caption>
                      <thead>
                        <tr>
                          <th scope="col">Organization</th>
                          <th scope="col">Code</th>
                          <th scope="col">Status</th>
                          <th scope="col">Created</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.recentOrganizations.map((org) => (
                          <tr key={org.id}>
                            <th scope="row" className="sa-primary-cell">
                              {org.name}
                            </th>
                            <td data-label="Code">
                              <code className="sa-code">{org.code}</code>
                            </td>
                            <td data-label="Status">
                              <StatusBadge
                                label={org.is_active ? 'Active' : 'Inactive'}
                                tone={org.is_active ? 'success' : 'danger'}
                              />
                            </td>
                            <td data-label="Created">{formatDate(org.created_at)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          </>
        ) : null}
      </div>
    </PlatformLayout>
  )
}

export default SuperAdminDashboardPage
