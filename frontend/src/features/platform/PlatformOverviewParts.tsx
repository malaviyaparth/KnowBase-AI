import type { ReactNode } from 'react'
import { Building2, ClipboardList } from 'lucide-react'
import { EmptyState } from '../../components/ui/StateNotice.js'
import { StatusBadge } from '../../components/ui/StatusBadge.js'
import type { CompanyRequestItem, OrganizationListItem } from './api.js'
import { formatDashboardCount, formatDashboardDate } from './formatters.js'
import './PlatformDashboard.css'

export function PlatformMetricCard({
  label,
  value,
  meta,
  icon,
}: {
  label: string
  value: number | null
  meta: string
  icon: ReactNode
}) {
  return (
    <article className="platform-metric-card">
      <div className="platform-metric-top">
        <h3 className="platform-metric-label">{label}</h3>
        <span className="platform-metric-icon" aria-hidden="true">
          {icon}
        </span>
      </div>
      <p className="platform-metric-value">{formatDashboardCount(value)}</p>
      <p className="platform-metric-meta">{meta}</p>
    </article>
  )
}

export function PlatformDashboardSkeleton({ label }: { label: string }) {
  return (
    <div aria-busy="true" aria-label={label}>
      <div className="platform-metrics-grid" role="status">
        <span className="sr-only">Loading platform overview…</span>
        {[1, 2, 3, 4].map((index) => (
          <div className="platform-skeleton-card" key={index} aria-hidden="true">
            <div className="kb-skeleton platform-skeleton-line-sm" />
            <div className="kb-skeleton platform-skeleton-line-lg" />
            <div className="kb-skeleton platform-skeleton-line-md" />
          </div>
        ))}
      </div>
      <div className="platform-panels-grid platform-panels-grid-spacing" aria-hidden="true">
        {[1, 2].map((index) => (
          <div className="platform-skeleton-panel" key={index}>
            <div className="kb-skeleton platform-skeleton-line-sm" />
            <div className="kb-skeleton platform-skeleton-row" />
            <div className="kb-skeleton platform-skeleton-row" />
          </div>
        ))}
      </div>
    </div>
  )
}

export function RecentPendingRequestsPanel({
  requests,
  totalPending,
}: {
  requests: CompanyRequestItem[]
  totalPending: number | null
}) {
  return (
    <section className="platform-panel" aria-labelledby="pending-requests-heading">
      <div className="platform-panel-header">
        <div>
          <h2 id="pending-requests-heading" className="platform-panel-title">
            Recent Pending Requests
          </h2>
          <p className="platform-panel-subtitle">
            Latest company onboarding submissions awaiting review
          </p>
        </div>
        <span className="platform-panel-count">
          {formatDashboardCount(totalPending)} total
        </span>
      </div>

      {requests.length === 0 ? (
        <div className="platform-panel-body-padded">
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
          <table className="platform-table">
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
              {requests.map((request) => (
                <tr key={request.id}>
                  <th scope="row" className="platform-primary-cell">
                    {request.company_name}
                  </th>
                  <td data-label="Applicant">
                    <span>{request.owner_name}</span>
                    <span className="platform-secondary-text">{request.email}</span>
                  </td>
                  <td data-label="Documents">
                    {request.documents.length} {request.documents.length === 1 ? 'PDF' : 'PDFs'}
                  </td>
                  <td data-label="Status">
                    <StatusBadge label="Pending" tone="warning" />
                  </td>
                  <td data-label="Submitted">{formatDashboardDate(request.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

export function RecentOrganizationsPanel({
  organizations,
  totalOrganizations,
}: {
  organizations: OrganizationListItem[]
  totalOrganizations: number | null
}) {
  return (
    <section className="platform-panel" aria-labelledby="recent-organizations-heading">
      <div className="platform-panel-header">
        <div>
          <h2 id="recent-organizations-heading" className="platform-panel-title">
            Recent Organizations
          </h2>
          <p className="platform-panel-subtitle">
            Most recently provisioned tenant workspaces
          </p>
        </div>
        <span className="platform-panel-count">
          {formatDashboardCount(totalOrganizations)} total
        </span>
      </div>

      {organizations.length === 0 ? (
        <div className="platform-panel-body-padded">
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
          <table className="platform-table">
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
              {organizations.map((org) => (
                <tr key={org.id}>
                  <th scope="row" className="platform-primary-cell">
                    {org.name}
                  </th>
                  <td data-label="Code">
                    <code className="platform-code">{org.code}</code>
                  </td>
                  <td data-label="Status">
                    <StatusBadge
                      label={org.is_active ? 'Active' : 'Inactive'}
                      tone={org.is_active ? 'success' : 'danger'}
                    />
                  </td>
                  <td data-label="Created">{formatDashboardDate(org.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
