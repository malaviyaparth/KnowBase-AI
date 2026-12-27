import { useCallback, useState } from 'react'
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { AlertCircle, ArrowLeft, LogOut } from 'lucide-react'
import type {
  CurrentUserResponse,
  LoginMembership,
  LoginResponse,
  SelectOrganizationResponse,
} from './api/auth.js'
import ActivationPage from './pages/ActivationPage.js'
import LoginPage from './pages/LoginPage.js'
import OrganizationSelectionPage from './pages/OrganizationSelectionPage.js'
import ForgotPasswordPage from './pages/ForgotPasswordPage.js'
import ResetPasswordPage from './pages/ResetPasswordPage.js'
import ProfilePage from './pages/ProfilePage.js'
import AdminDashboardPage from './pages/platform/AdminDashboardPage.js'
import AdminManagementPage from './pages/platform/AdminManagementPage.js'
import SuperAdminDashboardPage from './pages/platform/SuperAdminDashboardPage.js'
import CompanyRegistrationPage from './pages/onboarding/CompanyRegistrationPage.js'
import RegistrationRequestsPage from './pages/onboarding/RegistrationRequestsPage.js'
import RequestDetailPage from './pages/onboarding/RequestDetailPage.js'
import OrganizationManagementPage from './pages/platform/OrganizationManagementPage.js'
import CompanyDashboardPage from './pages/organization/CompanyDashboardPage.js'
import DepartmentManagementPage from './pages/organization/DepartmentManagementPage.js'
import MemberManagementPage from './pages/organization/MemberManagementPage.js'
import MemberInvitationManagementPage from './pages/organization/MemberInvitationManagementPage.js'
import type { CompanyRole } from './features/company-dashboard/api.js'
import './App.css'

export type AuthSession = LoginResponse & {
  selectedMembership: LoginMembership | null
}

function getAuthenticatedLandingPath(session: AuthSession): string | null {
  if (session.user.role === 'SuperAdmin') {
    return '/platform/superadmin'
  }
  if (session.user.role === 'Admin') {
    return '/platform/admin'
  }
  if (session.memberships.length > 1 && !session.selectedMembership) {
    return '/select-organization'
  }
  if (session.selectedMembership && isCompanyRole(session.selectedMembership.role)) {
    return '/org'
  }
  return null
}

function isCompanyRole(role: string): role is CompanyRole {
  return role === 'CompanyOwner' || role === 'HR' || role === 'Manager' || role === 'Employee'
}

function ForbiddenView({
  fallbackLabel,
  onBack,
  onLogout,
}: {
  fallbackLabel: string
  onBack: () => void
  onLogout: () => void
}) {
  return (
    <main className="profile-shell">
      <section className="profile-content" aria-labelledby="forbidden-title">
        <div className="profile-section">
          <div className="profile-section-heading">
            <span className="profile-section-icon" aria-hidden="true">
              <AlertCircle size={18} />
            </span>
            <div>
              <h1 id="forbidden-title">Access restricted</h1>
              <p>You do not have permission to view this page.</p>
            </div>
          </div>
          <div className="profile-edit-actions">
            <button className="primary-button profile-action-button" type="button" onClick={onBack}>
              <ArrowLeft size={16} aria-hidden="true" /> {fallbackLabel}
            </button>
            <button className="secondary-text-button" type="button" onClick={onLogout}>
              <LogOut size={16} aria-hidden="true" /> Sign out
            </button>
          </div>
        </div>
      </section>
    </main>
  )
}

function App() {
  const [session, setSession] = useState<AuthSession | null>(null)
  const [loginNotice, setLoginNotice] = useState('')
  const navigate = useNavigate()

  const handleAuthenticated = (loginResponse: LoginResponse) => {
    setLoginNotice('')
    const nextSession: AuthSession = {
      ...loginResponse,
      selectedMembership: loginResponse.memberships.length === 1 ? loginResponse.memberships[0] : null,
    }
    setSession(nextSession)

    if (nextSession.user.role === 'SuperAdmin') {
      navigate('/platform/superadmin')
      return
    }
    if (nextSession.user.role === 'Admin') {
      navigate('/platform/admin')
      return
    }
    navigate(nextSession.memberships.length > 1 ? '/select-organization' : nextSession.selectedMembership ? '/org' : '/')
  }

  const handleOrganizationSelected = (result: SelectOrganizationResponse) => {
    setSession((current) => current ? {
      ...current,
      access_token: result.access_token,
      token_type: result.token_type,
      expires_in: result.expires_in,
      selectedMembership: result.membership,
    } : current)
    navigate('/org', { replace: true })
  }

  const handleProfileUpdated = useCallback((updatedUser: CurrentUserResponse) => {
    setSession((current) => current ? { ...current, user: updatedUser } : current)
  }, [])

  const handleLogout = useCallback(() => {
    setSession(null)
    navigate('/', { replace: true })
  }, [navigate])

  const handleActivationLoginNavigation = useCallback(() => {
    setSession(null)
    navigate('/', { replace: true })
  }, [navigate])

  const handleSessionExpired = useCallback(() => {
    setSession(null)
    setLoginNotice('Your session has expired. Please sign in again.')
    navigate('/', { replace: true })
  }, [navigate])

  const handlePasswordChanged = useCallback((detail: string) => {
    setSession(null)
    setLoginNotice(`${detail} Please sign in with your new password.`)
    navigate('/', { replace: true })
  }, [navigate])

  const handleNavigateToProfile = useCallback(() => navigate('/profile'), [navigate])

  const handleNavigateToSelectOrg = useCallback(() => navigate('/select-organization'), [navigate])

  const handleResetPasswordNavigation = useCallback((token: string) => {
    navigate('/reset-password', { replace: true, state: { resetToken: token } })
  }, [navigate])

  const getBackDestination = (activeSession: AuthSession): string => {
    return getAuthenticatedLandingPath(activeSession) ?? '/'
  }

  const getFallbackLabel = (activeSession: AuthSession): string => {
    if (activeSession.user.role === 'SuperAdmin' || activeSession.user.role === 'Admin') {
      return 'Go to dashboard'
    }
    if (activeSession.memberships.length > 1 && !activeSession.selectedMembership) {
      return 'Select organization'
    }
    return 'Return home'
  }

  const rootRedirect = session ? getAuthenticatedLandingPath(session) : null

  return (
    <Routes>
      <Route
        path="/"
        element={rootRedirect && session && (session.user.role || session.selectedMembership || session.memberships.length > 1) ? (
          <Navigate to={rootRedirect} replace />
        ) : (
          <LoginPage
            onAuthenticated={handleAuthenticated}
            onNavigateToProfile={handleNavigateToProfile}
            onSelectOrganization={handleNavigateToSelectOrg}
            notice={loginNotice}
            session={session}
          />
        )}
      />
      <Route path="/login" element={<Navigate to="/" replace />} />
      <Route
        path="/company-registration"
        element={<CompanyRegistrationPage />}
      />
      <Route
        path="/activate"
        element={(
          <ActivationPage
            onNavigateToLogin={handleActivationLoginNavigation}
            onNavigateToResetPassword={handleResetPasswordNavigation}
          />
        )}
      />
      <Route
        path="/forgot-password"
        element={<ForgotPasswordPage onNavigateToLogin={handleActivationLoginNavigation} />}
      />
      <Route
        path="/reset-password"
        element={(
          <ResetPasswordPage
            onNavigateToLogin={handleActivationLoginNavigation}
            onNavigateToForgotPassword={() => navigate('/forgot-password')}
          />
        )}
      />
      <Route
        path="/platform/superadmin"
        element={!session ? (
          <Navigate to="/" replace />
        ) : session.user.role === 'SuperAdmin' ? (
          <SuperAdminDashboardPage
            accessToken={session.access_token}
            user={session.user}
            onLogout={handleLogout}
            onSessionExpired={handleSessionExpired}
          />
        ) : (
          <ForbiddenView
            fallbackLabel={getFallbackLabel(session)}
            onBack={() => navigate(getBackDestination(session), { replace: true })}
            onLogout={handleLogout}
          />
        )}
      />
      <Route
        path="/platform/admins"
        element={!session ? (
          <Navigate to="/" replace />
        ) : session.user.role === 'SuperAdmin' ? (
          <AdminManagementPage
            accessToken={session.access_token}
            user={session.user}
            onLogout={handleLogout}
            onSessionExpired={handleSessionExpired}
          />
        ) : (
          <ForbiddenView
            fallbackLabel={getFallbackLabel(session)}
            onBack={() => navigate(getBackDestination(session), { replace: true })}
            onLogout={handleLogout}
          />
        )}
      />
      <Route
        path="/platform/admin"
        element={!session ? (
          <Navigate to="/" replace />
        ) : session.user.role === 'Admin' ? (
          <AdminDashboardPage
            accessToken={session.access_token}
            user={session.user}
            onLogout={handleLogout}
            onSessionExpired={handleSessionExpired}
          />
        ) : (
          <ForbiddenView
            fallbackLabel={getFallbackLabel(session)}
            onBack={() => navigate(getBackDestination(session), { replace: true })}
            onLogout={handleLogout}
          />
        )}
      />
      <Route
        path="/platform/requests"
        element={!session ? (
          <Navigate to="/" replace />
        ) : session.user.role === 'SuperAdmin' || session.user.role === 'Admin' ? (
          <RegistrationRequestsPage
            accessToken={session.access_token}
            user={session.user}
            onLogout={handleLogout}
            onSessionExpired={handleSessionExpired}
          />
        ) : (
          <ForbiddenView
            fallbackLabel={getFallbackLabel(session)}
            onBack={() => navigate(getBackDestination(session), { replace: true })}
            onLogout={handleLogout}
          />
        )}
      />
      <Route
        path="/platform/requests/:requestId"
        element={!session ? (
          <Navigate to="/" replace />
        ) : session.user.role === 'SuperAdmin' || session.user.role === 'Admin' ? (
          <RequestDetailPage
            accessToken={session.access_token}
            user={session.user}
            onLogout={handleLogout}
            onSessionExpired={handleSessionExpired}
          />
        ) : (
          <ForbiddenView
            fallbackLabel={getFallbackLabel(session)}
            onBack={() => navigate(getBackDestination(session), { replace: true })}
            onLogout={handleLogout}
          />
        )}
      />
      <Route
        path="/platform/organizations"
        element={!session ? (
          <Navigate to="/" replace />
        ) : session.user.role === 'SuperAdmin' || session.user.role === 'Admin' ? (
          <OrganizationManagementPage
            accessToken={session.access_token}
            user={session.user}
            onLogout={handleLogout}
            onSessionExpired={handleSessionExpired}
          />
        ) : (
          <ForbiddenView
            fallbackLabel={getFallbackLabel(session)}
            onBack={() => navigate(getBackDestination(session), { replace: true })}
            onLogout={handleLogout}
          />
        )}
      />
      <Route
        path="/profile"
        element={session ? (
          <ProfilePage
            accessToken={session.access_token}
            selectedMembership={session.selectedMembership}
            onBack={() => navigate(getBackDestination(session))}
            onLogout={handleLogout}
            onSessionExpired={handleSessionExpired}
            onPasswordChanged={handlePasswordChanged}
            onProfileUpdated={handleProfileUpdated}
          />
        ) : <Navigate to="/" replace />}
      />
      <Route
        path="/org"
        element={!session ? (
          <Navigate to="/" replace />
        ) : session.selectedMembership && isCompanyRole(session.selectedMembership.role) ? (
          <CompanyDashboardPage
            accessToken={session.access_token}
            user={session.user}
            membership={session.selectedMembership}
            onLogout={handleLogout}
            onSwitchOrganization={session.memberships.length > 1 ? handleNavigateToSelectOrg : undefined}
            onSessionExpired={handleSessionExpired}
          />
        ) : (
          <ForbiddenView
            fallbackLabel={getFallbackLabel(session)}
            onBack={() => navigate(getBackDestination(session), { replace: true })}
            onLogout={handleLogout}
          />
        )}
      />
      <Route
        path="/org/departments"
        element={!session ? (
          <Navigate to="/" replace />
        ) : session.selectedMembership && isCompanyRole(session.selectedMembership.role) && session.selectedMembership.role !== 'Employee' ? (
          <DepartmentManagementPage
            accessToken={session.access_token}
            user={session.user}
            membership={session.selectedMembership}
            onLogout={handleLogout}
            onSwitchOrganization={session.memberships.length > 1 ? handleNavigateToSelectOrg : undefined}
            onSessionExpired={handleSessionExpired}
          />
        ) : (
          <ForbiddenView
            fallbackLabel={getFallbackLabel(session)}
            onBack={() => navigate(getBackDestination(session), { replace: true })}
            onLogout={handleLogout}
          />
        )}
      />
      <Route
        path="/org/members"
        element={!session ? (
          <Navigate to="/" replace />
        ) : session.selectedMembership && isCompanyRole(session.selectedMembership.role) && session.selectedMembership.role !== 'Employee' ? (
          <MemberManagementPage
            accessToken={session.access_token}
            user={session.user}
            membership={session.selectedMembership}
            onLogout={handleLogout}
            onSwitchOrganization={session.memberships.length > 1 ? handleNavigateToSelectOrg : undefined}
            onSessionExpired={handleSessionExpired}
          />
        ) : (
          <ForbiddenView
            fallbackLabel={getFallbackLabel(session)}
            onBack={() => navigate(getBackDestination(session), { replace: true })}
            onLogout={handleLogout}
          />
        )}
      />
      <Route
        path="/org/invitations"
        element={!session ? (
          <Navigate to="/" replace />
        ) : session.selectedMembership && isCompanyRole(session.selectedMembership.role) && session.selectedMembership.role !== 'Employee' ? (
          <MemberInvitationManagementPage
            accessToken={session.access_token}
            user={session.user}
            membership={session.selectedMembership}
            onLogout={handleLogout}
            onSwitchOrganization={session.memberships.length > 1 ? handleNavigateToSelectOrg : undefined}
            onSessionExpired={handleSessionExpired}
          />
        ) : (
          <ForbiddenView
            fallbackLabel={getFallbackLabel(session)}
            onBack={() => navigate(getBackDestination(session), { replace: true })}
            onLogout={handleLogout}
          />
        )}
      />
      <Route
        path="/select-organization"
        element={session && session.memberships.length > 1 ? (
          <OrganizationSelectionPage
            session={session}
            selectedMembership={session.selectedMembership}
            onSelected={handleOrganizationSelected}
            onLogout={handleLogout}
            onProfile={handleNavigateToProfile}
          />
        ) : <Navigate to="/" replace />}
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export default App
