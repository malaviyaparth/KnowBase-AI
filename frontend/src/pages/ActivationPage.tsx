import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import axios from 'axios'
import { AlertCircle, ArrowLeft, BookOpen, CheckCircle2, Eye, EyeOff, LoaderCircle, ShieldCheck } from 'lucide-react'
import { completeActivation, validateActivationToken, type ActivationCompleteResponse, type ActivationPreview } from '../api/activation.js'
import { getApiDetail, isStrongPassword, PASSWORD_POLICY, USERNAME_PATTERN } from '../api/passwordPolicy.js'
import './ActivationPage.css'

type ActivationPageProps = {
  onNavigateToLogin: () => void
  onNavigateToResetPassword: (token: string) => void
}

type PageState = 'validating' | 'ready' | 'submitting' | 'success' | 'invalid' | 'unavailable' | 'conflict'

type ActivationFields = {
  username: string
  fullName: string
  password: string
  confirmPassword: string
}

type ActivationErrors = Partial<Record<keyof ActivationFields, string>>

const ACTIVATION_PURPOSES = new Set(['admin_invite', 'owner_activation', 'member_invite'])

function readFragmentToken(hash: string): string {
  return new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash).get('token')?.trim() ?? ''
}

function getValidationMessage(error: unknown): string {
  if (!axios.isAxiosError(error)) return 'This activation link could not be verified. Please sign in or contact your administrator.'
  if (!error.response) return 'We couldn’t reach KnowBase AI to verify this link. Check your connection and try again.'
  if (error.response.status === 400 || error.response.status === 404 || error.response.status === 422) {
    return 'This activation link is invalid, expired, or has already been used. You can sign in if your account is already active, or contact your administrator for help.'
  }
  if (error.response.status >= 500) return 'KnowBase AI is temporarily unavailable. Please try again shortly.'
  return 'This activation link could not be verified. Please sign in or contact your administrator.'
}

function getCompletionState(error: unknown): {
  state: PageState
  message: string
  fieldErrors?: ActivationErrors
} {
  if (!axios.isAxiosError(error)) {
    return { state: 'unavailable', message: 'We couldn’t complete activation. Please try again.' }
  }
  if (!error.response) {
    return { state: 'unavailable', message: 'Unable to reach KnowBase AI. Check your connection and try again.' }
  }
  if (error.response.status === 400) {
    return { state: 'invalid', message: 'This activation link is invalid, expired, or has already been used. Sign in if your account is already active, or contact your administrator.' }
  }
  if (error.response.status === 401) {
    return { state: 'ready', message: 'The password provided was not accepted for this existing account. Enter the current account password and try again.' }
  }
  if (error.response.status === 409) {
    const detail = getApiDetail(error)
    if (detail && detail.toLowerCase().includes('username')) {
      return {
        state: 'ready',
        message: 'That username is already taken. Choose a different username and try again.',
        fieldErrors: { username: 'This username is already taken.' },
      }
    }
    return { state: 'conflict', message: 'This link can no longer be completed because the account or membership may already be set up. Try signing in or contact your administrator.' }
  }
  if (error.response.status === 422) {
    const detail = getApiDetail(error)
    return { state: 'ready', message: detail ?? 'Please review the account details and password requirements, then try again.' }
  }
  if (error.response.status >= 500) {
    return { state: 'unavailable', message: 'KnowBase AI is temporarily unavailable. Please try again shortly.' }
  }
  return { state: 'ready', message: 'We couldn’t complete activation. Please review your details and try again.' }
}

function ActivationPage({ onNavigateToLogin, onNavigateToResetPassword }: ActivationPageProps) {
  const location = useLocation()
  const navigate = useNavigate()
  const [token] = useState(() => readFragmentToken(location.hash))
  const [state, setState] = useState<PageState>(token ? 'validating' : 'invalid')
  const [preview, setPreview] = useState<ActivationPreview | null>(null)
  const [completion, setCompletion] = useState<ActivationCompleteResponse | null>(null)
  const [fields, setFields] = useState<ActivationFields>({ username: '', fullName: '', password: '', confirmPassword: '' })
  const [errors, setErrors] = useState<ActivationErrors>({})
  const [message, setMessage] = useState('')
  const [isPasswordVisible, setIsPasswordVisible] = useState(false)
  const [isConfirmVisible, setIsConfirmVisible] = useState(false)
  const validationRequest = useRef<Promise<ActivationPreview> | null>(null)

  useEffect(() => {
    document.title = 'Activate account · KnowBase AI'
  }, [])

  useEffect(() => {
    if (location.hash) {
      navigate(`${location.pathname}${location.search}`, { replace: true })
    }
    if (!token) return

    let active = true
    validationRequest.current ??= validateActivationToken(token)
    validationRequest.current
      .then((result) => {
        if (!active) return
        if (result.purpose === 'password_reset') {
          onNavigateToResetPassword(token)
          return
        }
        if (!ACTIVATION_PURPOSES.has(result.purpose)) {
          setState('invalid')
          setMessage('This link is not an account activation link. Use the correct email link or sign in.')
          return
        }
        setPreview(result)
        setFields((current) => ({
          ...current,
          fullName: result.full_name ?? '',
        }))
        setState('ready')
      })
      .catch((error: unknown) => {
        if (!active) return
        setMessage(getValidationMessage(error))
        const isUnavailable = axios.isAxiosError(error) && (!error.response || error.response.status >= 500)
        setState(isUnavailable ? 'unavailable' : 'invalid')
      })

    return () => { active = false }
  }, [location.hash, location.pathname, location.search, navigate, onNavigateToResetPassword, token])

  const isNewAccount = preview ? !preview.account_exists : false
  const needsUsername = isNewAccount
  const needsFullName = isNewAccount && !preview?.full_name
  const showPasswordPolicy = isNewAccount
  const isProcessing = state === 'validating' || state === 'submitting'

  const updateField = (field: keyof ActivationFields, value: string) => {
    setFields((current) => ({ ...current, [field]: value }))
    setErrors((current) => ({ ...current, [field]: undefined }))
    setMessage('')
  }

  const validateFields = (): ActivationErrors => {
    const nextErrors: ActivationErrors = {}
    if (needsUsername && !fields.username.trim()) nextErrors.username = 'Enter a username.'
    if (needsUsername && fields.username.trim() && !USERNAME_PATTERN.test(fields.username.trim())) {
      nextErrors.username = 'Use 3–50 characters: letters, numbers, dots, underscores, or hyphens.'
    }
    if (needsFullName && !fields.fullName.trim()) nextErrors.fullName = 'Enter your full name.'
    if (!fields.password) nextErrors.password = preview?.account_exists ? 'Enter your current account password.' : 'Create a password.'
    else if (showPasswordPolicy && !isStrongPassword(fields.password)) nextErrors.password = PASSWORD_POLICY
    if (!preview?.account_exists) {
      if (!fields.confirmPassword) nextErrors.confirmPassword = 'Confirm your password.'
      else if (fields.password !== fields.confirmPassword) nextErrors.confirmPassword = 'The passwords do not match.'
    }
    return nextErrors
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (state !== 'ready' || !preview || !token) return
    const nextErrors = validateFields()
    setErrors(nextErrors)
    setMessage('')
    if (Object.keys(nextErrors).length > 0) return

    setState('submitting')
    try {
      const result = await completeActivation({
        token,
        ...(needsUsername ? { username: fields.username.trim() } : {}),
        ...(needsFullName ? { full_name: fields.fullName.trim() } : {}),
        password: fields.password,
      })
      setCompletion(result)
      setState('success')
    } catch (error: unknown) {
      const result = getCompletionState(error)
      setMessage(result.message)
      if (result.fieldErrors) {
        setErrors((current) => ({ ...current, ...result.fieldErrors }))
      }
      setState(result.state)
    }
  }

  const contentTitle = state === 'success'
    ? 'Account activated'
    : state === 'invalid'
      ? 'Activation link unavailable'
      : state === 'conflict'
        ? 'Account already set up'
        : state === 'unavailable'
          ? 'We couldn’t verify this link'
          : preview?.account_exists
            ? 'Accept your invitation'
            : 'Activate your account'

  return (
    <main className="activation-shell">
      <header className="activation-header">
        <Link className="brand" to="/" onClick={onNavigateToLogin} aria-label="KnowBase AI sign in">
          <span className="brand-mark" aria-hidden="true"><BookOpen size={19} strokeWidth={2.1} /></span>
          <span>KnowBase AI</span>
        </Link>
        <span className="activation-secure"><ShieldCheck size={16} aria-hidden="true" /> Secure account setup</span>
      </header>

      <section className="activation-content" aria-labelledby="activation-title">
        <div className="activation-heading-block">
          <span className={`activation-state-icon${state === 'success' ? ' is-success' : state === 'invalid' || state === 'conflict' || state === 'unavailable' ? ' is-error' : ''}`} aria-hidden="true">
            {state === 'validating' || state === 'submitting'
              ? <LoaderCircle className="loading-icon" size={22} />
              : state === 'success'
                ? <CheckCircle2 size={22} />
                : state === 'invalid' || state === 'conflict' || state === 'unavailable'
                  ? <AlertCircle size={22} />
                  : <ShieldCheck size={22} />}
          </span>
          <p className="activation-eyebrow">KNOWBASE AI ACCOUNT</p>
          <h1 className="activation-title" id="activation-title">{contentTitle}</h1>
          <p className="activation-description">
            {state === 'success'
              ? 'Your account setup is complete. You can now sign in to KnowBase AI.'
              : preview && state === 'ready'
                ? 'Confirm your account details and finish setting up secure access.'
                : state === 'validating'
                  ? 'We’re checking that your one-time activation link is valid.'
                  : state === 'submitting'
                    ? 'Your account details are being securely confirmed.'
                    : state === 'invalid'
                      ? 'This one-time link cannot be used to activate an account.'
                      : state === 'conflict'
                        ? 'This account or invitation has already been completed.'
                        : state === 'unavailable'
                          ? 'The activation link could not be checked right now.'
                          : 'Set up your KnowBase AI account using the details from your invitation.'}
          </p>
        </div>

        {state === 'validating' && (
          <div className="activation-loading" role="status" aria-live="polite">
            <LoaderCircle className="loading-icon" size={18} aria-hidden="true" /> Checking activation link…
          </div>
        )}

        {state === 'ready' && preview && (
          <form className="activation-form" onSubmit={handleSubmit} noValidate>
            {message && <div className="activation-alert" role="alert"><AlertCircle size={17} aria-hidden="true" /><span>{message}</span></div>}

            <div className="activation-invite-summary">
              <div className="activation-summary-row"><span>Email</span><strong>{preview.email}</strong></div>
              {preview.company && <div className="activation-summary-row"><span>Organization</span><strong>{preview.company}</strong></div>}
              {preview.role && <div className="activation-summary-row"><span>Invited role</span><strong>{preview.role}</strong></div>}
            </div>

            {needsUsername && (
              <div className="field">
                <label className="field-label" htmlFor="activation-username">Username</label>
                <input
                  className="text-control"
                  id="activation-username"
                  name="username"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="Choose a username"
                  value={fields.username}
                  onChange={(event) => updateField('username', event.target.value)}
                  aria-invalid={Boolean(errors.username)}
                  aria-describedby={errors.username ? 'activation-username-error' : undefined}
                  disabled={isProcessing}
                  required
                />
                {errors.username && <p className="field-error" id="activation-username-error">{errors.username}</p>}
              </div>
            )}

            {needsFullName && (
              <div className="field">
                <label className="field-label" htmlFor="activation-full-name">Full name</label>
                <input
                  className="text-control"
                  id="activation-full-name"
                  name="full_name"
                  autoComplete="name"
                  placeholder="Enter your full name"
                  value={fields.fullName}
                  onChange={(event) => updateField('fullName', event.target.value)}
                  aria-invalid={Boolean(errors.fullName)}
                  aria-describedby={errors.fullName ? 'activation-full-name-error' : undefined}
                  disabled={isProcessing}
                  required
                />
                {errors.fullName && <p className="field-error" id="activation-full-name-error">{errors.fullName}</p>}
              </div>
            )}

            <div className="field">
              <label className="field-label" htmlFor="activation-password">{preview.account_exists ? 'Current account password' : 'Create password'}</label>
              <div className="password-wrap">
                <input
                  className="text-control"
                  id="activation-password"
                  name="password"
                  type={isPasswordVisible ? 'text' : 'password'}
                  autoComplete={preview.account_exists ? 'current-password' : 'new-password'}
                  placeholder={preview.account_exists ? 'Enter your current password' : 'Create a strong password'}
                  value={fields.password}
                  onChange={(event) => updateField('password', event.target.value)}
                  aria-invalid={Boolean(errors.password)}
                  aria-describedby={errors.password ? 'activation-password-error' : showPasswordPolicy ? 'activation-password-policy' : undefined}
                  disabled={isProcessing}
                  required
                />
                <button className="password-toggle" type="button" onClick={() => setIsPasswordVisible((visible) => !visible)} aria-label={isPasswordVisible ? 'Hide password' : 'Show password'} aria-pressed={isPasswordVisible} disabled={isProcessing}>
                  {isPasswordVisible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                </button>
              </div>
              {showPasswordPolicy && <p className="activation-help" id="activation-password-policy">{PASSWORD_POLICY}</p>}
              {errors.password && <p className="field-error" id="activation-password-error">{errors.password}</p>}
            </div>

            {!preview.account_exists && (
              <div className="field">
                <label className="field-label" htmlFor="activation-confirm-password">Confirm password</label>
                <div className="password-wrap">
                  <input
                    className="text-control"
                    id="activation-confirm-password"
                    name="confirmPassword"
                    type={isConfirmVisible ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="Enter the password again"
                    value={fields.confirmPassword}
                    onChange={(event) => updateField('confirmPassword', event.target.value)}
                    aria-invalid={Boolean(errors.confirmPassword)}
                    aria-describedby={errors.confirmPassword ? 'activation-confirm-error' : undefined}
                    disabled={isProcessing}
                    required
                  />
                  <button className="password-toggle" type="button" onClick={() => setIsConfirmVisible((visible) => !visible)} aria-label={isConfirmVisible ? 'Hide confirmation password' : 'Show confirmation password'} aria-pressed={isConfirmVisible} disabled={isProcessing}>
                    {isConfirmVisible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                  </button>
                </div>
                {errors.confirmPassword && <p className="field-error" id="activation-confirm-error">{errors.confirmPassword}</p>}
              </div>
            )}

            <button className="primary-button" type="submit" disabled={isProcessing}>
              {isProcessing ? <><LoaderCircle size={17} className="loading-icon" aria-hidden="true" /> Activating…</> : 'Activate account'}
            </button>
          </form>
        )}

        {state === 'submitting' && (
          <div className="activation-loading" role="status" aria-live="polite">
            <LoaderCircle className="loading-icon" size={18} aria-hidden="true" /> Completing account activation…
          </div>
        )}

        {(state === 'invalid' || state === 'unavailable' || state === 'conflict') && (
          <div className="activation-result">
            <div className="activation-alert" role="status"><AlertCircle size={17} aria-hidden="true" /><span>{message || 'This activation link is missing, invalid, or expired.'}</span></div>
            <button className="primary-button" type="button" onClick={onNavigateToLogin}>Go to sign in</button>
          </div>
        )}

        {state === 'success' && completion && (
          <div className="activation-result" role="status" aria-live="polite">
            <div className="activation-success-message">
              <CheckCircle2 size={19} aria-hidden="true" />
              <div><strong>Account setup complete</strong><span>{completion.detail}</span></div>
            </div>
            <button className="primary-button" type="button" onClick={onNavigateToLogin}>Continue to sign in</button>
          </div>
        )}

        {state === 'ready' && !preview && message && (
          <div className="activation-result">
            <div className="activation-alert" role="alert"><AlertCircle size={17} aria-hidden="true" /><span>{message}</span></div>
            <button className="primary-button" type="button" onClick={onNavigateToLogin}>Go to sign in</button>
          </div>
        )}

        <div className="activation-footer-link">
          <button type="button" onClick={onNavigateToLogin}><ArrowLeft size={15} aria-hidden="true" /> Back to sign in</button>
        </div>
      </section>

      <footer className="activation-page-footer">© {new Date().getFullYear()} KnowBase AI · Secure access for your team</footer>
    </main>
  )
}

export default ActivationPage
