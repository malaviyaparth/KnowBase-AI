import { useEffect, useState } from 'react'
import { Building2, ClipboardList, LoaderCircle, RefreshCw, Users } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { LoginMembership, LoginUser } from '../../api/auth.js'
import { PageHeader } from '../../components/ui/PageHeader.js'
import { EmptyState, ErrorNotice } from '../../components/ui/StateNotice.js'
import {
  CompanyDashboardAccessError,
  fetchCompanyDashboard,
  type CompanyDashboardData,
  type CompanyRole,
} from '../../features/company-dashboard/api.js'
import { OrganizationLayout } from '../../layouts/OrganizationLayout.js'
import './CompanyDashboardPage.css'

type CompanyDashboardPageProps = {
  accessToken: string
  user: LoginUser
  membership: LoginMembership
  onLogout: () => void
  onSwitchOrganization?: () => void
  onSessionExpired: () => void
}

type DashboardError = { kind: 'forbidden' | 'failed'; message: string } | null

type MetricCardProps = {
  label: string
  value: number | null
  meta: string
  icon: typeof Building2
}

function MetricCard({ label, value, meta, icon: Icon }: MetricCardProps) {
  return (
    <article className="company-metric-card">
      <div className="company-metric-top">
        <h2 className="company-metric-label">{label}</h2>
        <span className="company-metric-icon"><Icon size={17} aria-hidden="true" /></span>
      </div>
      <p className="company-metric-value">{value === null ? '—' : value.toLocaleString()}</p>
      <p className="company-metric-meta">{meta}</p>
    </article>
  )
}

function roleLabel(role: CompanyRole): string {
  if (role === 'HR') return 'HR'
  if (role === 'CompanyOwner') return 'Company Owner'
  return role
}

function CompanyDashboardPage({
  accessToken,
  user,
  membership,
  onLogout,
  onSwitchOrganization,
  onSessionExpired,
}: CompanyDashboardPageProps) {
  const role = membership.role as CompanyRole
  const [data, setData] = useState<CompanyDashboardData | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [error, setError] = useState<DashboardError>(null)
  const [reloadCount, setReloadCount] = useState(0)
  const [departmentLoadFailed, setDepartmentLoadFailed] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    fetchCompanyDashboard(accessToken, role, membership.department_id, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        setData(result)
        setDepartmentLoadFailed(role !== 'Employee' && Boolean(membership.department_id) && result.departmentName === null)
        setError(null)
      })
      .catch((requestError: unknown) => {
        if (controller.signal.aborted) return
        if (requestError instanceof CompanyDashboardAccessError) {
          if (requestError.kind === 'unauthorized') {
            onSessionExpired()
            return
          }
          setError({
            kind: requestError.kind === 'forbidden' ? 'forbidden' : 'failed',
            message: requestError.message,
          })
          return
        }
        setError({ kind: 'failed', message: 'We couldn’t load the organization dashboard. Please try again.' })
      })
      .finally(() => {
        if (controller.signal.aborted) return
        setIsLoading(false)
        setIsRefreshing(false)
      })
    return () => controller.abort()
  }, [accessToken, membership.department_id, onSessionExpired, reloadCount, role])

  useEffect(() => {
    document.title = `${membership.name} Dashboard · KnowBase AI`
  }, [membership.name])

  const handleRefresh = () => {
    if (isLoading || isRefreshing) return
    if (data) setIsRefreshing(true)
    else setIsLoading(true)
    setError(null)
    setReloadCount((count) => count + 1)
  }

  const isEmployee = role === 'Employee'
  const isManager = role === 'Manager'

  return (
    <OrganizationLayout
      role={role}
      organizationName={membership.name}
      userFullName={user.full_name}
      onLogout={onLogout}
      onSwitchOrganization={onSwitchOrganization}
    >
      <div className="company-dashboard">
        <PageHeader
          eyebrow="Organization workspace"
          title="Company Dashboard"
          description={`A clear overview of your ${membership.name} workspace.`}
          actions={(
            <button className="kb-btn kb-btn-secondary" type="button" onClick={handleRefresh} disabled={isLoading || isRefreshing}>
              {isRefreshing
                ? <><LoaderCircle size={15} className="loading-icon" aria-hidden="true" /><span>Refreshing…</span></>
                : <><RefreshCw size={15} aria-hidden="true" /><span>Refresh</span></>}
            </button>
          )}
        />

        <section className="company-welcome" aria-labelledby="company-welcome-title">
          <div className="company-welcome-mark" aria-hidden="true"><Building2 size={22} /></div>
          <div className="company-welcome-copy">
            <p className="company-welcome-eyebrow">{membership.name}</p>
            <h2 id="company-welcome-title">Welcome, {user.full_name}</h2>
            <p>Your workspace is ready. Here’s your access and the information available to your role.</p>
          </div>
          <div className="company-identity-list" aria-label="Your organization access">
            <div><span>Role</span><strong>{roleLabel(role)}</strong></div>
            <div><span>Department</span><strong>{membership.department_id
              ? (isEmployee
                ? 'Assigned department'
                : departmentLoadFailed ? 'Department details unavailable' : data?.departmentName ?? (isLoading ? 'Loading…' : 'Assigned department'))
              : 'Not assigned'}</strong></div>
          </div>
        </section>

        {isLoading ? (
          <section className="company-dashboard-skeleton" aria-label="Loading organization dashboard" aria-busy="true">
            <span className="kb-visually-hidden">Loading organization dashboard…</span>
            {[0, 1, 2].map((item) => <div className="company-skeleton-card" key={item}><span /><span /><span /></div>)}
          </section>
        ) : error ? (
          <ErrorNotice message={error.message} onRetry={error.kind === 'failed' ? handleRefresh : undefined} />
        ) : data ? (
          <>
            {data.partialErrorMessage && <ErrorNotice tone="warning" message={data.partialErrorMessage} onRetry={handleRefresh} retryLabel="Retry" />}
            {isEmployee ? (
              <section className="company-employee-note" aria-label="Dashboard summary">
                <EmptyState
                  icon={<Building2 size={20} />}
                  title="Your personal workspace"
                  description="Your dashboard shows your organization access and department context. Department, member, and invitation data is not available for your role."
                />
              </section>
            ) : (
              <section aria-labelledby="company-metrics-heading">
                <h2 className="kb-visually-hidden" id="company-metrics-heading">Role-scoped organization statistics</h2>
                {data.metrics.departments === 0 && data.metrics.members === 0 && data.metrics.pendingInvitations === 0 ? (
                  <EmptyState
                    icon={<Building2 size={20} />}
                    title="Your workspace is just getting started"
                    description="No departments, members, or pending invitations are currently visible within your access scope."
                  />
                ) : (
                  <div className="company-metrics-grid">
                    <MetricCard
                      label={isManager ? 'Your department' : 'Departments'}
                      value={data.metrics.departments}
                      meta={isManager ? 'Department in your assigned scope' : 'Departments in this organization'}
                      icon={Building2}
                    />
                    <MetricCard
                      label={role === 'CompanyOwner' ? 'Members' : 'Employees'}
                      value={data.metrics.members}
                      meta={isManager ? 'Employees in your department' : role === 'HR' ? 'Employees in your access scope' : 'Members in this organization'}
                      icon={Users}
                    />
                    <MetricCard
                      label="Pending invitations"
                      value={data.metrics.pendingInvitations}
                      meta={isManager ? 'Employee invitations in your department' : role === 'HR' ? 'Employee invitations in your access scope' : 'Invitations awaiting acceptance'}
                      icon={ClipboardList}
                    />
                  </div>
                )}
              </section>
            )}
          </>
        ) : null}

        <section className="company-profile-callout" aria-label="Profile access">
          <div>
            <h2>Your account</h2>
            <p>Manage your profile details and sign-in settings.</p>
          </div>
          <Link className="kb-btn kb-btn-secondary" to="/profile">Open profile</Link>
        </section>
      </div>
    </OrganizationLayout>
  )
}

export default CompanyDashboardPage
