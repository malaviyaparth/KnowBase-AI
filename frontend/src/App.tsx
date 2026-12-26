import { useCallback, useState } from 'react'
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom'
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
import './App.css'

export type AuthSession = LoginResponse & {
  selectedMembership: LoginMembership | null
}

function App() {
  const [session, setSession] = useState<AuthSession | null>(null)
  const [loginNotice, setLoginNotice] = useState('')
  const navigate = useNavigate()

  const handleAuthenticated = (loginResponse: LoginResponse) => {
    setLoginNotice('')
    setSession({
      ...loginResponse,
      selectedMembership: loginResponse.memberships.length === 1 ? loginResponse.memberships[0] : null,
    })
    navigate(loginResponse.memberships.length > 1 ? '/select-organization' : '/')
  }

  const handleOrganizationSelected = (result: SelectOrganizationResponse) => {
    setSession((current) => current ? {
      ...current,
      access_token: result.access_token,
      token_type: result.token_type,
      expires_in: result.expires_in,
      selectedMembership: result.membership,
    } : current)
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

  return (
    <Routes>
      <Route
        path="/"
        element={(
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
        path="/profile"
        element={session ? (
          <ProfilePage
            accessToken={session.access_token}
            selectedMembership={session.selectedMembership}
            onBack={() => navigate(session.memberships.length > 1 && !session.selectedMembership ? '/select-organization' : '/')}
            onLogout={handleLogout}
            onSessionExpired={handleSessionExpired}
            onPasswordChanged={handlePasswordChanged}
            onProfileUpdated={handleProfileUpdated}
          />
        ) : <Navigate to="/" replace />}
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
