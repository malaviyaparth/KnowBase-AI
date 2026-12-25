import { useRef, useState, type FormEvent } from 'react'
import axios from 'axios'
import { AlertCircle, ArrowLeft, BookOpen, CheckCircle2, Eye, EyeOff, LoaderCircle, LockKeyhole } from 'lucide-react'
import { resetPassword } from '../api/auth.js'

type ResetPasswordPageProps = {
  onNavigateToLogin: () => void
  onNavigateToForgotPassword: () => void
}

type ResetFields = {
  newPassword: string
  confirmPassword: string
}

type ResetFieldErrors = Partial<Record<keyof ResetFields, string>>

type ResetPageState = 'form' | 'submitting' | 'success' | 'invalid' | 'unavailable'

const PASSWORD_POLICY = 'Use at least 8 characters with an uppercase letter, a lowercase letter, a number, and a special character. Passwords may not exceed 72 UTF-8 bytes.'

function getResetToken(): string {
  return new URLSearchParams(window.location.hash.slice(1)).get('token')?.trim() ?? ''
}

function isValidPassword(password: string): boolean {
  return (
    new TextEncoder().encode(password).length <= 72 &&
    [...password].length >= 8 &&
    /[A-Z]/.test(password) &&
    /[a-z]/.test(password) &&
    /[0-9]/.test(password) &&
    /[^A-Za-z0-9]/.test(password)
  )
}

function clearResetTokenFromUrl(): void {
  if (window.location.hash) {
    window.history.replaceState({}, '', window.location.pathname + window.location.search)
  }
}

function getRequestError(error: unknown): { state: ResetPageState; message: string; passwordError?: string } {
  if (!axios.isAxiosError(error)) {
    return { state: 'unavailable', message: 'Something went wrong. Please try again.' }
  }
  if (!error.response) {
    return { state: 'unavailable', message: 'Unable to reach KnowBase AI. Check your connection and try again.' }
  }
  if (error.response.status === 400 || error.response.status === 404) {
    return { state: 'invalid', message: 'This reset link is invalid, expired, or has already been used. Request a new password-reset link to continue.' }
  }
  if (error.response.status === 422) {
    const detail = (error.response.data as { detail?: unknown } | undefined)?.detail
    return {
      state: 'form',
      message: 'Please review the password requirements and try again.',
      passwordError: typeof detail === 'string' ? detail : PASSWORD_POLICY,
    }
  }
  if (error.response.status === 403) {
    return { state: 'unavailable', message: 'This account cannot reset its password right now. Contact your organization administrator for help.' }
  }
  if (error.response.status >= 500) {
    return { state: 'unavailable', message: 'KnowBase AI is temporarily unavailable. Please try again shortly.' }
  }
  return { state: 'unavailable', message: 'We couldn’t reset your password. Please try again.' }
}

function validateFields(fields: ResetFields): ResetFieldErrors {
  const errors: ResetFieldErrors = {}
  if (!fields.newPassword) {
    errors.newPassword = 'Enter a new password.'
  } else if (!isValidPassword(fields.newPassword)) {
    errors.newPassword = PASSWORD_POLICY
  }
  if (!fields.confirmPassword) {
    errors.confirmPassword = 'Confirm your new password.'
  } else if (fields.newPassword !== fields.confirmPassword) {
    errors.confirmPassword = 'The passwords do not match.'
  }
  return errors
}

function ResetPasswordPage({ onNavigateToLogin, onNavigateToForgotPassword }: ResetPasswordPageProps) {
  const [token] = useState(getResetToken)
  const [fields, setFields] = useState<ResetFields>({ newPassword: '', confirmPassword: '' })
  const [errors, setErrors] = useState<ResetFieldErrors>({})
  const [message, setMessage] = useState('')
  const [state, setState] = useState<ResetPageState>(token ? 'form' : 'invalid')
  const [isNewPasswordVisible, setIsNewPasswordVisible] = useState(false)
  const [isConfirmPasswordVisible, setIsConfirmPasswordVisible] = useState(false)
  const submissionLock = useRef(false)

  const isSubmitting = state === 'submitting'

  const updateField = (field: keyof ResetFields, value: string) => {
    setFields((current) => ({ ...current, [field]: value }))
    setErrors((current) => ({ ...current, [field]: undefined }))
    setMessage('')
    if (state === 'unavailable' || state === 'invalid') setState(token ? 'form' : 'invalid')
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!token || submissionLock.current || state === 'success') return

    const nextErrors = validateFields(fields)
    setErrors(nextErrors)
    setMessage('')
    if (Object.keys(nextErrors).length > 0) return

    submissionLock.current = true
    setState('submitting')
    try {
      await resetPassword({ token, new_password: fields.newPassword })
      clearResetTokenFromUrl()
      setFields({ newPassword: '', confirmPassword: '' })
      setState('success')
    } catch (error: unknown) {
      const result = getRequestError(error)
      setMessage(result.message)
      if (result.passwordError) {
        setErrors((current) => ({ ...current, newPassword: result.passwordError }))
      }
      if (result.state === 'invalid') clearResetTokenFromUrl()
      setState(result.state)
    } finally {
      submissionLock.current = false
    }
  }

  return (
    <main className="auth-shell">
      <section className="auth-panel" aria-labelledby="reset-password-title">
        <div className="auth-panel-inner">
          <a className="brand" href="/" onClick={(event) => { event.preventDefault(); onNavigateToLogin() }} aria-label="KnowBase AI sign in">
            <span className="brand-mark" aria-hidden="true"><BookOpen size={19} strokeWidth={2.1} /></span>
            <span>KnowBase AI</span>
          </a>

          {state === 'success' ? (
            <section className="reset-state-panel" aria-live="polite">
              <div className="reset-state-icon is-success" aria-hidden="true"><CheckCircle2 size={22} /></div>
              <h1 className="reset-state-title" id="reset-password-title">Password reset complete</h1>
              <p className="auth-description">Your password has been changed. You can now sign in with your new password.</p>
              <button className="primary-button reset-state-action" type="button" onClick={onNavigateToLogin}>
                <ArrowLeft size={16} aria-hidden="true" /> Return to Login
              </button>
            </section>
          ) : state === 'invalid' ? (
            <section className="reset-state-panel" aria-live="polite">
              <div className="reset-state-icon is-error" aria-hidden="true"><AlertCircle size={22} /></div>
              <h1 className="reset-state-title" id="reset-password-title">Reset link unavailable</h1>
              <p className="auth-description">{message || 'This password-reset link is missing or no longer valid. Request a new reset link to continue.'}</p>
              <button className="primary-button reset-state-action" type="button" onClick={onNavigateToForgotPassword}>
                Request a New Reset Link
              </button>
            </section>
          ) : (
            <>
              <h1 className="auth-heading" id="reset-password-title">Reset your password</h1>
              <p className="auth-description">Create a new password for your KnowBase AI account.</p>

              <form className="login-form reset-password-form" onSubmit={submit} noValidate>
                {message && (
                  <div className="form-error" role="alert">
                    <AlertCircle size={17} aria-hidden="true" />
                    <span>{message}</span>
                  </div>
                )}

                <div className="field">
                  <label className="field-label" htmlFor="new-password">New Password</label>
                  <div className="password-wrap">
                    <input
                      className="text-control"
                      id="new-password"
                      name="new-password"
                      type={isNewPasswordVisible ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={fields.newPassword}
                      onChange={(event) => updateField('newPassword', event.target.value)}
                      aria-invalid={Boolean(errors.newPassword)}
                      aria-describedby={errors.newPassword ? 'new-password-error' : 'password-policy'}
                      disabled={isSubmitting}
                      required
                    />
                    <button
                      className="password-toggle"
                      type="button"
                      onClick={() => setIsNewPasswordVisible((visible) => !visible)}
                      aria-label={isNewPasswordVisible ? 'Hide new password' : 'Show new password'}
                      aria-pressed={isNewPasswordVisible}
                      disabled={isSubmitting}
                    >
                      {isNewPasswordVisible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                    </button>
                  </div>
                  {errors.newPassword
                    ? <p className="field-error" id="new-password-error">{errors.newPassword}</p>
                    : <p className="reset-password-help" id="password-policy">{PASSWORD_POLICY}</p>}
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="confirm-password">Confirm Password</label>
                  <div className="password-wrap">
                    <input
                      className="text-control"
                      id="confirm-password"
                      name="confirm-password"
                      type={isConfirmPasswordVisible ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={fields.confirmPassword}
                      onChange={(event) => updateField('confirmPassword', event.target.value)}
                      aria-invalid={Boolean(errors.confirmPassword)}
                      aria-describedby={errors.confirmPassword ? 'confirm-password-error' : undefined}
                      disabled={isSubmitting}
                      required
                    />
                    <button
                      className="password-toggle"
                      type="button"
                      onClick={() => setIsConfirmPasswordVisible((visible) => !visible)}
                      aria-label={isConfirmPasswordVisible ? 'Hide confirmation password' : 'Show confirmation password'}
                      aria-pressed={isConfirmPasswordVisible}
                      disabled={isSubmitting}
                    >
                      {isConfirmPasswordVisible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                    </button>
                  </div>
                  {errors.confirmPassword && <p className="field-error" id="confirm-password-error">{errors.confirmPassword}</p>}
                </div>

                <button className="primary-button" type="submit" disabled={isSubmitting}>
                  {isSubmitting
                    ? <><LoaderCircle size={17} className="loading-icon" aria-hidden="true" /> Resetting password…</>
                    : <><LockKeyhole size={16} aria-hidden="true" /> Reset Password</>}
                </button>
                <button className="secondary-text-button" type="button" onClick={onNavigateToLogin} disabled={isSubmitting}>
                  <ArrowLeft size={15} aria-hidden="true" /> Return to Login
                </button>
              </form>
            </>
          )}
        </div>
        <footer className="auth-footer">© {new Date().getFullYear()} KnowBase AI · Secure access for your team</footer>
      </section>

      <aside className="auth-aside" aria-label="KnowBase AI account security">
        <div className="aside-grid" aria-hidden="true" />
        <div className="aside-content">
          <div className="aside-icon" aria-hidden="true"><BookOpen size={23} strokeWidth={1.8} /></div>
          <h2 className="aside-title">A stronger password protects your workspace.</h2>
          <p className="aside-copy">Choose a password that meets the account security requirements, then sign in with your updated credentials.</p>
        </div>
      </aside>
    </main>
  )
}

export default ResetPasswordPage
