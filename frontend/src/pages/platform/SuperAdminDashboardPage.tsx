import { useEffect } from 'react'
import { Building2, CheckCircle2, ClipboardList, LoaderCircle, RefreshCw, Users } from 'lucide-react'
import type { LoginUser } from '../../api/auth.js'
import { PageHeader } from '../../components/ui/PageHeader.js'
import { ErrorNotice } from '../../components/ui/StateNotice.js'
import { fetchSuperAdminDashboard } from '../../features/platform/api.js'
import { usePlatformDashboard } from '../../features/platform/usePlatformDashboard.js'
import { formatDashboardCount } from '../../features/platform/formatters.js'
import {
  PlatformDashboardSkeleton,
  PlatformMetricCard,
  RecentOrganizationsPanel,
  RecentPendingRequestsPanel,
} from '../../features/platform/PlatformOverviewParts.js'
import { PlatformLayout } from '../../layouts/PlatformLayout.js'

type SuperAdminDashboardPageProps = {
  accessToken: string
  user: LoginUser
  onLogout: () => void
  onSessionExpired: () => void
}

function SuperAdminDashboardPage({
  accessToken,
  user,
  onLogout,
  onSessionExpired,
}: SuperAdminDashboardPageProps) {
  const { data, isLoading, isRefreshing, error, handleRefresh } = usePlatformDashboard(
    fetchSuperAdminDashboard,
    accessToken,
    onSessionExpired,
    'We couldn’t load the SuperAdmin dashboard. Please try again.',
  )

  useEffect(() => {
    document.title = 'SuperAdmin Dashboard · KnowBase AI'
  }, [])

  return (
    <PlatformLayout role="SuperAdmin" userFullName={user.full_name} onLogout={onLogout}>
      <div className="platform-dashboard">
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
          <PlatformDashboardSkeleton label="Loading SuperAdmin dashboard" />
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
                  label="Platform Admins"
                  value={data.metrics.totalAdmins}
                  meta={`${formatDashboardCount(data.metrics.activeAdmins)} active · ${formatDashboardCount(data.metrics.pendingAdminInvitations)} pending invites`}
                  icon={<Users size={17} />}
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

export default SuperAdminDashboardPage
