import { useEffect, useState } from 'react'
import type { LoginMembership, LoginResponse, SelectOrganizationResponse } from './api/auth.js'
import ActivationPage from './pages/ActivationPage.js'
import LoginPage from './pages/LoginPage.js'
import OrganizationSelectionPage from './pages/OrganizationSelectionPage.js'
import ForgotPasswordPage from './pages/ForgotPasswordPage.js'
import ResetPasswordPage from './pages/ResetPasswordPage.js'
import './App.css'

type AuthSession = LoginResponse & {
  selectedMembership: LoginMembership | null
}

function App() {
  const [session, setSession] = useState<AuthSession | null>(null)
  const [path, setPath] = useState(window.location.pathname)

  useEffect(() => {
    const handlePopState = () => setPath(window.location.pathname)
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  useEffect(() => {
    if (path === '/select-organization' && !session) {
      window.history.replaceState({}, '', '/')
    }
  }, [path, session])

  const navigate = (nextPath: string, replace = false) => {
    if (replace) window.history.replaceState({}, '', nextPath)
    else window.history.pushState({}, '', nextPath)
    setPath(nextPath)
  }

  const handleAuthenticated = (loginResponse: LoginResponse) => {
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

  const handleLogout = () => {
    setSession(null)
    navigate('/', true)
  }

  const handleActivationLoginNavigation = () => {
    setSession(null)
    navigate('/', true)
  }

  const handleResetPasswordNavigation = (token: string) => {
    navigate(`/reset-password#token=${encodeURIComponent(token)}`, true)
  }

  if (path === '/activate') {
    return (
      <ActivationPage
        onNavigateToLogin={handleActivationLoginNavigation}
        onNavigateToResetPassword={handleResetPasswordNavigation}
      />
    )
  }

  if (path === '/forgot-password') {
    return <ForgotPasswordPage onNavigateToLogin={handleActivationLoginNavigation} />
  }

  if (path === '/reset-password') {
    return (
      <ResetPasswordPage
        onNavigateToLogin={handleActivationLoginNavigation}
        onNavigateToForgotPassword={() => navigate('/forgot-password')}
      />
    )
  }

  if (path === '/select-organization' && session && session.memberships.length > 1) {
    return (
      <OrganizationSelectionPage
        session={session}
        selectedMembership={session.selectedMembership}
        onSelected={handleOrganizationSelected}
        onLogout={handleLogout}
      />
    )
  }

  return (
    <LoginPage
      onAuthenticated={handleAuthenticated}
      onForgotPassword={() => navigate('/forgot-password')}
      session={session}
    />
  )
}

export default App
