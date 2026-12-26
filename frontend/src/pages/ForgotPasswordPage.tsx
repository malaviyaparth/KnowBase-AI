import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import axios from 'axios'
import { AlertCircle, ArrowLeft, BookOpen, Check, LoaderCircle, Mail } from 'lucide-react'
import { forgotPassword } from '../api/auth.js'

type ForgotPasswordPageProps = {
  onNavigateToLogin: () => void
}

function getForgotPasswordError(error: unknown): string {
  if (!axios.isAxiosError(error)) {
    return 'Something went wrong. Please try again.'
  }

  if (!error.response) {
    return 'Unable to reach KnowBase AI. Check your connection and try again.'
  }

  if (error.response.status === 429) {
    return 'Too many password reset requests. Please wait before trying again.'
  }

  if (error.response.status === 422) {
    return 'Enter a valid email address and try again.'
  }

  if (error.response.status >= 500) {
    return 'KnowBase AI is temporarily unavailable. Please try again shortly.'
  }

  return 'We couldn’t process your request. Please try again.'
}

function ForgotPasswordPage({ onNavigateToLogin }: ForgotPasswordPageProps) {
  const [email, setEmail] = useState('')
  const [fieldError, setFieldError] = useState('')
  const [formError, setFormError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  useEffect(() => {
    document.title = 'Forgot password · KnowBase AI'
  }, [])

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSubmitting) return

    const normalizedEmail = email.trim()
    setFormError('')

    if (!normalizedEmail) {
      setFieldError('Enter your email address.')
      return
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setFieldError('Enter a valid email address.')
      return
    }

    setFieldError('')
    setIsSubmitting(true)

    try {
      const response = await forgotPassword({ email: normalizedEmail })
      setSuccessMessage(response.detail)
    } catch (error: unknown) {
      setFormError(getForgotPasswordError(error))
    } finally {
      setIsSubmitting(false)
    }
  }

  const updateEmail = (value: string) => {
    setEmail(value)
    setFieldError('')
    setFormError('')
  }

  return (
    <main className="auth-shell">
      <section className="auth-panel" aria-labelledby="forgot-password-title">
        <div className="auth-panel-inner">
          <Link className="brand" to="/" onClick={onNavigateToLogin} aria-label="KnowBase AI sign in">
            <span className="brand-mark" aria-hidden="true"><BookOpen size={19} strokeWidth={2.1} /></span>
            <span>KnowBase AI</span>
          </Link>

          {successMessage ? (
            <section className="forgot-success success-panel" aria-live="polite">
              <h1 className="success-title" id="forgot-password-title"><Check size={19} aria-hidden="true" /> Check your email</h1>
              <p className="success-copy">{successMessage}</p>
              <button className="secondary-text-button" type="button" onClick={onNavigateToLogin}>
                <ArrowLeft size={15} aria-hidden="true" /> Back to sign in
              </button>
            </section>
          ) : (
            <>
              <h1 className="auth-heading" id="forgot-password-title">Forgot your password?</h1>
              <p className="auth-description">Enter your registered email address and we’ll send you a password-reset link.</p>

              <form className="login-form" onSubmit={submit} noValidate>
                {formError && (
                  <div className="form-error" role="alert">
                    <AlertCircle size={17} aria-hidden="true" />
                    <span>{formError}</span>
                  </div>
                )}

                <div className="field">
                  <label className="field-label" htmlFor="forgot-email">Email address</label>
                  <input
                    className="text-control"
                    id="forgot-email"
                    name="email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder="you@company.com"
                    value={email}
                    onChange={(event) => updateEmail(event.target.value)}
                    aria-invalid={Boolean(fieldError)}
                    aria-describedby={fieldError ? 'forgot-email-error' : undefined}
                    disabled={isSubmitting}
                    required
                  />
                  {fieldError && <p className="field-error" id="forgot-email-error">{fieldError}</p>}
                </div>

                <button className="primary-button" type="submit" disabled={isSubmitting}>
                  {isSubmitting
                    ? <><LoaderCircle size={17} className="loading-icon" aria-hidden="true" /> Sending…</>
                    : <><Mail size={16} aria-hidden="true" /> Send Reset Link</>}
                </button>

                <button className="secondary-text-button" type="button" onClick={onNavigateToLogin}>
                  <ArrowLeft size={15} aria-hidden="true" /> Back to sign in
                </button>
              </form>
            </>
          )}
        </div>
        <footer className="auth-footer">© {new Date().getFullYear()} KnowBase AI · Secure access for your team</footer>
      </section>

      <aside className="auth-aside" aria-label="KnowBase AI password recovery">
        <div className="aside-grid" aria-hidden="true" />
        <div className="aside-content">
          <div className="aside-icon" aria-hidden="true"><BookOpen size={23} strokeWidth={1.8} /></div>
          <h2 className="aside-title">Restore secure access to your workspace.</h2>
          <p className="aside-copy">Request a one-time reset link, then follow the instructions sent to your registered email address.</p>
        </div>
      </aside>
    </main>
  )
}

export default ForgotPasswordPage
