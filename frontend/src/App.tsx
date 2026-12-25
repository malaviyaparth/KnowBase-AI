import { useState } from 'react'
import type { LoginResponse } from './api/auth.js'
import LoginPage from './pages/LoginPage.js'
import './App.css'

function App() {
  const [session, setSession] = useState<LoginResponse | null>(null)

  const handleAuthenticated = (authenticatedSession: LoginResponse) => {
    if (authenticatedSession.memberships.length > 1) {
      window.history.pushState({}, '', '/select-organization')
    }
    setSession(authenticatedSession)
  }

  return <LoginPage onAuthenticated={handleAuthenticated} session={session} />
}

export default App
