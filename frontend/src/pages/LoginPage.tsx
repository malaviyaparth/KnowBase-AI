import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import axios from 'axios'
import { AlertCircle, BookOpen, Building2, Check, Eye, EyeOff, LockKeyhole, LoaderCircle, UserRound } from 'lucide-react'
import { login, type LoginMembership, type LoginResponse } from '../api/auth.js'

type LoginSession = LoginResponse & {
  selectedMembership?: LoginMembership | null
}

type LoginPageProps = {
  onAuthenticated: (session: LoginResponse) => void
  onNavigateToProfile: () => void
  onSelectOrganization: () => void
  notice: string
  session: LoginSession | null
}

type LoginFields = {
  identifier: string
  password: string
}

type FieldErrors = Partial<Record<keyof LoginFields, string>>

function getLoginError(error: unknown): string {
  if (!axios.isAxiosError(error)) {
    return 'Something went wrong. Please try again.'
  }

  if (!error.response) {
    return 'Unable to reach KnowBase AI. Check your connection and try again.'
  }

  if (error.response.status === 401) {
    return 'We couldn’t sign you in with those details. Check your email or username and password, then try again.'
  }

  if (error.response.status === 429) {
    return 'Too many sign-in attempts. Please wait a moment before trying again.'
  }

  if (error.response.status >= 500) {
    return 'KnowBase AI is temporarily unavailable. Please try again shortly.'
  }

  if (error.response.status === 422) {
    return 'Please check your sign-in details and try again.'
  }

  return 'We couldn’t complete your sign-in. Please try again.'
}

function validate(fields: LoginFields): FieldErrors {
  const errors: FieldErrors = {}

  if (!fields.identifier.trim()) {
    errors.identifier = 'Enter your email or username.'
  }

  if (!fields.password) {
    errors.password = 'Enter your password.'
  }

  return errors
}

function LoginPage({ onAuthenticated, onNavigateToProfile, onSelectOrganization, notice, session }: LoginPageProps) {
  const [fields, setFields] = useState<LoginFields>({ identifier: '', password: '' })
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState('')
  const [isPasswordVisible, setIsPasswordVisible] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)

  useEffect(() => {
    document.title = 'Sign in · KnowBase AI'
  }, [])

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSubmitting) return

    const errors = validate(fields)
    setFieldErrors(errors)
    setFormError('')
    if (Object.keys(errors).length > 0) return

    setIsSubmitting(true)
    try {
      const response = await login({
        identifier: fields.identifier.trim(),
        password: fields.password,
      })
      onAuthenticated(response)
    } catch (error: unknown) {
      setFormError(getLoginError(error))
    } finally {
      setIsSubmitting(false)
    }
  }

  const updateField = (key: keyof LoginFields, value: string) => {
    setFields((current) => ({ ...current, [key]: value }))
    setFieldErrors((current) => ({ ...current, [key]: undefined }))
    setFormError('')
  }

  const isMultiOrganization = (session?.memberships.length ?? 0) > 1
  const selectedMembership = session?.selectedMembership ?? null

  return (
    <main className="auth-shell">
      <section className="auth-panel" aria-labelledby="login-title">
        <div className="auth-panel-inner">
          <Link className="brand" to="/" aria-label="KnowBase AI home">
            <span className="brand-mark" aria-hidden="true"><BookOpen size={19} strokeWidth={2.1} /></span>
            <span>KnowBase AI</span>
          </Link>

          {notice && !session && <div className="profile-success login-notice" role="status"><Check size={17} aria-hidden="true" /><span>{notice}</span></div>}

          {session ? (
            <section className="success-panel" aria-live="polite">
              <h1 className="success-title" id="login-title"><Check size={19} aria-hidden="true" /> You’re signed in</h1>
              <p className="success-copy">Welcome, {session.user.full_name}. Your sign-in was verified.</p>
              {isMultiOrganization ? (
                <p className="success-detail">
                  {selectedMembership
                    ? `Active workspace: ${selectedMembership.name} (${selectedMembership.role}).`
                    : `Your account has access to ${session.memberships.length} organizations. Select an organization workspace to continue.`}
                </p>
              ) : (
                <p className="success-detail">
                  {selectedMembership
                    ? `Active workspace: ${selectedMembership.name} (${selectedMembership.role}). The post-login dashboard is not part of this module.`
                    : 'Your session is held in memory for this tab. The post-login dashboard is not part of this module.'}
                </p>
              )}
              <div className="login-session-actions">
                {isMultiOrganization && (
                  <button className="secondary-text-button login-profile-link" type="button" onClick={onSelectOrganization}>
                    <Building2 size={16} aria-hidden="true" /> {selectedMembership ? 'Switch organization' : 'Select organization'}
                  </button>
                )}
                <button className="secondary-text-button login-profile-link" type="button" onClick={onNavigateToProfile}>
                  <UserRound size={16} aria-hidden="true" /> View My Profile
                </button>
              </div>
            </section>
          ) : (
            <>
              <h1 className="auth-heading" id="login-title">Welcome back</h1>
              <p className="auth-description">Sign in to access your organization’s knowledge workspace.</p>

              <form className="login-form" onSubmit={submit} noValidate>
                {formError && (
                  <div className="form-error" role="alert">
                    <AlertCircle size={17} aria-hidden="true" />
                    <span>{formError}</span>
                  </div>
                )}

                <div className="field">
                  <label className="field-label" htmlFor="identifier">Email or username</label>
                  <input
                    className="text-control"
                    id="identifier"
                    name="identifier"
                    type="text"
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder="you@company.com or username"
                    value={fields.identifier}
                    onChange={(event) => updateField('identifier', event.target.value)}
                    aria-invalid={Boolean(fieldErrors.identifier)}
                    aria-describedby={fieldErrors.identifier ? 'identifier-error' : undefined}
                    disabled={isSubmitting}
                    required
                  />
                  {fieldErrors.identifier && <p className="field-error" id="identifier-error">{fieldErrors.identifier}</p>}
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="password">Password</label>
                  <div className="password-wrap">
                    <input
                      className="text-control"
                      id="password"
                      name="password"
                      type={isPasswordVisible ? 'text' : 'password'}
                      autoComplete="current-password"
                      placeholder="Enter your password"
                      value={fields.password}
                      onChange={(event) => updateField('password', event.target.value)}
                      aria-invalid={Boolean(fieldErrors.password)}
                      aria-describedby={fieldErrors.password ? 'password-error' : undefined}
                      disabled={isSubmitting}
                      required
                    />
                    <button
                      className="password-toggle"
                      type="button"
                      onClick={() => setIsPasswordVisible((visible) => !visible)}
                      aria-label={isPasswordVisible ? 'Hide password' : 'Show password'}
                      aria-pressed={isPasswordVisible}
                      disabled={isSubmitting}
                    >
                      {isPasswordVisible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                    </button>
                  </div>
                  {fieldErrors.password && <p className="field-error" id="password-error">{fieldErrors.password}</p>}
                </div>

                <div className="form-meta">
                  <Link className="text-link" to="/forgot-password">
                    Forgot password?
                  </Link>
                </div>

                <button className="primary-button" type="submit" disabled={isSubmitting}>
                  {isSubmitting ? <><LoaderCircle size={17} className="loading-icon" aria-hidden="true" /> Signing in…</> : <><LockKeyhole size={16} aria-hidden="true" /> Sign in</>}
                </button>
              </form>
              <p className="auth-register-prompt">
                New organization?{' '}
                <Link className="text-link" to="/company-registration">
                  Register your company
                </Link>
              </p>
            </>
          )}
        </div>
        <footer className="auth-footer">© {new Date().getFullYear()} KnowBase AI · Secure access for your team</footer>
      </section>

      <aside className="auth-aside" aria-label="KnowBase AI product information">
        <div className="aside-grid" aria-hidden="true" />
        <div className="aside-content">
          <div className="aside-icon" aria-hidden="true"><BookOpen size={23} strokeWidth={1.8} /></div>
          <h2 className="aside-title">Your team’s knowledge, in one place.</h2>
          <p className="aside-copy">A secure workspace for the information your organization relies on—organized for the people who need it.</p>
        </div>
      </aside>
    </main>
  )
}

export default LoginPage
