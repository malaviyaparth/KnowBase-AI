import { useEffect } from 'react'
import { Building2, CheckCircle2, ClipboardList, LoaderCircle, RefreshCw, XCircle } from 'lucide-react'
import type { LoginUser } from '../../api/auth.js'
import { PageHeader } from '../../components/ui/PageHeader.js'
import { ErrorNotice } from '../../components/ui/StateNotice.js'
import { fetchAdminDashboard } from '../../features/platform/api.js'
import { usePlatformDashboard } from '../../features/platform/usePlatformDashboard.js'
import { formatDashboardCount } from '../../features/platform/formatters.js'
import {
  PlatformDashboardSkeleton,
  PlatformMetricCard,
  RecentOrganizationsPanel,
  RecentPendingRequestsPanel,
} from '../../features/platform/PlatformOverviewParts.js'
import { PlatformLayout } from '../../layouts/PlatformLayout.js'

type AdminDashboardPageProps = {
  accessToken: string
  user: LoginUser
  onLogout: () => void
  onSessionExpired: () => void
}

function AdminDashboardPage({
  accessToken,
  user,
  onLogout,
  onSessionExpired,
}: AdminDashboardPageProps) {
  const { data, isLoading, isRefreshing, error, handleRefresh } = usePlatformDashboard(
    fetchAdminDashboard,
    accessToken,
    onSessionExpired,
    'We couldn’t load the Admin dashboard. Please try again.',
  )

  useEffect(() => {
    document.title = 'Admin Dashboard · KnowBase AI'
  }, [])

  return (
    <PlatformLayout role="Admin" userFullName={user.full_name} onLogout={onLogout}>
      <div className="platform-dashboard">
        <PageHeader
          eyebrow="Platform administration"
          title="Admin Dashboard"
          description="Monitor company registration requests awaiting review and tenant organization status."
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
          <PlatformDashboardSkeleton label="Loading Admin dashboard" />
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

            <section aria-labelledby="admin-metrics-heading">
              <h2 id="admin-metrics-heading" className="sr-only">
                Platform administration statistics
              </h2>
              <div className="platform-metrics-grid">
                <PlatformMetricCard
                  label="Organizations"
                  value={data.metrics.totalOrganizations}
                  meta={`${formatDashboardCount(data.metrics.activeOrganizations)} active organizations`}
                  icon={<Building2 size={17} />}
                />
                <PlatformMetricCard
                  label="Pending Requests"
                  value={data.metrics.pendingCompanyRequests}
                  meta="Company applications awaiting review"
                  icon={<ClipboardList size={17} />}
                />
                <PlatformMetricCard
                  label="Approved Requests"
                  value={data.metrics.approvedCompanyRequests}
                  meta="Awaiting owner account activation"
                  icon={<CheckCircle2 size={17} />}
                />
                <PlatformMetricCard
                  label="Rejected Requests"
                  value={data.metrics.rejectedCompanyRequests}
                  meta="Applications declined during review"
                  icon={<XCircle size={17} />}
                />
              </div>
            </section>

            <div className="platform-panels-grid">
              <RecentPendingRequestsPanel
                requests={data.recentPendingRequests}
                totalPending={data.metrics.pendingCompanyRequests}
              />
              <RecentOrganizationsPanel
                organizations={data.recentOrganizations}
                totalOrganizations={data.metrics.totalOrganizations}
              />
            </div>
          </>
        ) : null}
      </div>
    </PlatformLayout>
  )
}

export default AdminDashboardPage
