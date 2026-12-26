import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import axios from 'axios'
import { AlertCircle, ArrowLeft, BookOpen, CheckCircle2, Eye, EyeOff, LoaderCircle, LockKeyhole, LogOut, Pencil, RefreshCw, Save, UserRound, X } from 'lucide-react'
import { changePassword, getCurrentUser, updateProfile, type CurrentUserResponse, type LoginMembership } from '../api/auth.js'
import { getApiDetail, isStrongPassword, PASSWORD_POLICY } from '../api/passwordPolicy.js'

type ProfilePageProps = {
  accessToken: string
  selectedMembership: LoginMembership | null
  onBack: () => void
  onLogout: () => void
  onSessionExpired: () => void
  onPasswordChanged: (detail: string) => void
  onProfileUpdated: (user: CurrentUserResponse) => void
}

type PasswordFields = {
  currentPassword: string
  newPassword: string
  confirmPassword: string
}

type PasswordFieldErrors = Partial<Record<keyof PasswordFields, string>>

function validatePasswordFields(fields: PasswordFields): PasswordFieldErrors {
  const errors: PasswordFieldErrors = {}
  if (!fields.currentPassword) errors.currentPassword = 'Enter your current password.'
  if (!fields.newPassword) {
    errors.newPassword = 'Enter a new password.'
  } else if (!isStrongPassword(fields.newPassword)) {
    errors.newPassword = PASSWORD_POLICY
  } else if (fields.newPassword === fields.currentPassword) {
    errors.newPassword = 'Your new password must be different from your current password.'
  }
  if (!fields.confirmPassword) {
    errors.confirmPassword = 'Confirm your new password.'
  } else if (fields.confirmPassword !== fields.newPassword) {
    errors.confirmPassword = 'The new passwords do not match.'
  }
  return errors
}

function ProfilePage({
  accessToken,
  selectedMembership,
  onBack,
  onLogout,
  onSessionExpired,
  onPasswordChanged,
  onProfileUpdated,
}: ProfilePageProps) {
  const [profile, setProfile] = useState<CurrentUserResponse | null>(null)
  const [isEditingProfile, setIsEditingProfile] = useState(false)
  const [fullName, setFullName] = useState('')
  const [profileError, setProfileError] = useState('')
  const [profileSuccess, setProfileSuccess] = useState('')
  const [isSavingProfile, setIsSavingProfile] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [reloadCount, setReloadCount] = useState(0)
  const [fields, setFields] = useState<PasswordFields>({ currentPassword: '', newPassword: '', confirmPassword: '' })
  const [errors, setErrors] = useState<PasswordFieldErrors>({})
  const [passwordError, setPasswordError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [visibleFields, setVisibleFields] = useState({ current: false, next: false, confirm: false })
  const submitLock = useRef(false)

  useEffect(() => {
    document.title = 'My Profile · KnowBase AI'
  }, [])

  useEffect(() => {
    let active = true
    getCurrentUser(accessToken)
      .then((user) => {
        if (active) setProfile(user)
      })
      .catch((error: unknown) => {
        if (!active) return
        if (axios.isAxiosError(error) && error.response?.status === 401) {
          onSessionExpired()
          return
        }
        setLoadError(!axios.isAxiosError(error) || !error.response
          ? 'Unable to reach KnowBase AI. Check your connection and try again.'
          : error.response.status >= 500
            ? 'KnowBase AI is temporarily unavailable. Please try again shortly.'
            : 'We couldn’t load your profile. Please try again.')
      })
      .finally(() => {
        if (active) setIsLoading(false)
      })
    return () => { active = false }
  }, [accessToken, onSessionExpired, reloadCount])

  const retryLoadProfile = () => {
    setIsLoading(true)
    setLoadError('')
    setReloadCount((count) => count + 1)
  }

  const updateField = (key: keyof PasswordFields, value: string) => {
    setFields((current) => ({ ...current, [key]: value }))
    setErrors((current) => ({ ...current, [key]: undefined }))
    setPasswordError('')
  }

  const submitPasswordChange = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submitLock.current) return

    const nextErrors = validatePasswordFields(fields)
    setErrors(nextErrors)
    setPasswordError('')
    if (Object.keys(nextErrors).length > 0) return

    submitLock.current = true
    setIsSubmitting(true)
    try {
      const result = await changePassword({
        current_password: fields.currentPassword,
        new_password: fields.newPassword,
      }, accessToken)
      setFields({ currentPassword: '', newPassword: '', confirmPassword: '' })
      onPasswordChanged(result.detail)
    } catch (error: unknown) {
      if (axios.isAxiosError(error) && error.response?.status === 401) {
        onSessionExpired()
        return
      }
      const detail = getApiDetail(error)
      if (axios.isAxiosError(error) && error.response?.status === 422) {
        setErrors((current) => ({ ...current, newPassword: detail ?? PASSWORD_POLICY }))
      } else if (axios.isAxiosError(error) && error.response?.status === 400) {
        setPasswordError(detail ?? 'We couldn’t change your password. Check your current password and try again.')
      } else if (axios.isAxiosError(error) && !error.response) {
        setPasswordError('Unable to reach KnowBase AI. Check your connection and try again.')
      } else if (axios.isAxiosError(error) && (error.response?.status ?? 0) >= 500) {
        setPasswordError('KnowBase AI is temporarily unavailable. Please try again shortly.')
      } else {
        setPasswordError('We couldn’t change your password. Please try again.')
      }
    } finally {
      submitLock.current = false
      setIsSubmitting(false)
    }
  }

  const startProfileEdit = () => {
    if (!profile) return
    setFullName(profile.full_name)
    setProfileError('')
    setProfileSuccess('')
    setIsEditingProfile(true)
  }

  const cancelProfileEdit = () => {
    setIsEditingProfile(false)
    setFullName(profile?.full_name ?? '')
    setProfileError('')
  }

  const submitProfileUpdate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSavingProfile || !profile) return
    const cleanName = fullName.trim()
    if (!cleanName || cleanName.length > 255) {
      setProfileError('Enter a full name between 1 and 255 characters.')
      return
    }

    setIsSavingProfile(true)
    setProfileError('')
    setProfileSuccess('')
    try {
      const updatedProfile = await updateProfile({ full_name: cleanName }, accessToken)
      setProfile(updatedProfile)
      setFullName(updatedProfile.full_name)
      onProfileUpdated(updatedProfile)
      setIsEditingProfile(false)
      setProfileSuccess('Your profile has been updated.')
    } catch (error: unknown) {
      if (axios.isAxiosError(error) && error.response?.status === 401) {
        onSessionExpired()
        return
      }
      const detail = getApiDetail(error)
      if (axios.isAxiosError(error) && error.response?.status === 422) {
        setProfileError(detail ?? 'Enter a valid full name of no more than 255 characters.')
      } else if (axios.isAxiosError(error) && !error.response) {
        setProfileError('Unable to reach KnowBase AI. Check your connection and try again.')
      } else if (axios.isAxiosError(error) && (error.response?.status ?? 0) >= 500) {
        setProfileError('KnowBase AI is temporarily unavailable. Please try again shortly.')
      } else {
        setProfileError(detail ?? 'We couldn’t update your profile. Please try again.')
      }
    } finally {
      setIsSavingProfile(false)
    }
  }

  const toggleVisibility = (key: keyof typeof visibleFields) => {
    setVisibleFields((current) => ({ ...current, [key]: !current[key] }))
  }

  const renderPasswordInput = (field: keyof PasswordFields, label: string, key: keyof typeof visibleFields, autoComplete: string) => {
    const id = `profile-${field.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`
    const errorId = `${id}-error`
    const error = errors[field]
    return (
      <div className="field" key={field}>
        <label className="field-label" htmlFor={id}>{label}</label>
        <div className="password-wrap">
          <input
            className="text-control"
            id={id}
            name={field}
            type={visibleFields[key] ? 'text' : 'password'}
            autoComplete={autoComplete}
            value={fields[field]}
            onChange={(event) => updateField(field, event.target.value)}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? errorId : field === 'newPassword' ? 'profile-password-policy' : undefined}
            disabled={isSubmitting}
            required
          />
          <button
            className="password-toggle"
            type="button"
            onClick={() => toggleVisibility(key)}
            aria-label={visibleFields[key] ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
            aria-pressed={visibleFields[key]}
            disabled={isSubmitting}
          >
            {visibleFields[key] ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
          </button>
        </div>
        {error && <p className="field-error" id={errorId}>{error}</p>}
        {!error && field === 'newPassword' && <p className="profile-password-help" id="profile-password-policy">{PASSWORD_POLICY}</p>}
      </div>
    )
  }

  const effectiveRole = profile?.role ?? selectedMembership?.role ?? null

  return (
    <main className="profile-shell">
      <header className="profile-header">
        <Link className="brand" to="/" aria-label="KnowBase AI home">
          <span className="brand-mark" aria-hidden="true"><BookOpen size={19} strokeWidth={2.1} /></span>
          <span>KnowBase AI</span>
        </Link>
        <div className="profile-header-actions">
          <button className="profile-logout" type="button" onClick={onBack}>
            <ArrowLeft size={16} aria-hidden="true" /> Back
          </button>
          <button className="profile-logout" type="button" onClick={onLogout}>
            <LogOut size={16} aria-hidden="true" /> Sign out
          </button>
        </div>
      </header>

      <section className="profile-content" aria-labelledby="profile-title">
        <div className="profile-page-heading">
          <p className="org-eyebrow">ACCOUNT</p>
          <h1 className="org-selection-title" id="profile-title">My Profile</h1>
          <p className="org-selection-description">View your account information and manage your password security.</p>
        </div>

        <section className="profile-section" aria-labelledby="profile-information-title">
          <div className="profile-section-heading">
            <span className="profile-section-icon" aria-hidden="true"><UserRound size={18} /></span>
            <div><h2 id="profile-information-title">Profile information</h2><p>Your account details from KnowBase AI.</p></div>
          </div>

          {isLoading ? (
            <div className="profile-loading" role="status"><LoaderCircle size={18} className="loading-icon" aria-hidden="true" /> Loading profile…</div>
          ) : loadError ? (
            <div className="profile-error-box">
              <div className="form-error" role="alert"><AlertCircle size={17} aria-hidden="true" /><span>{loadError}</span></div>
              <button className="secondary-text-button" type="button" onClick={retryLoadProfile}>
                <RefreshCw size={15} aria-hidden="true" /> Try again
              </button>
            </div>
          ) : profile ? (
            <>
              {profileSuccess && <div className="profile-success" role="status"><CheckCircle2 size={18} aria-hidden="true" /><span>{profileSuccess}</span></div>}
              {profileError && <div className="form-error" role="alert"><AlertCircle size={17} aria-hidden="true" /><span>{profileError}</span></div>}
              {isEditingProfile ? (
                <form className="profile-edit-form" onSubmit={submitProfileUpdate} noValidate>
                  <div className="field">
                    <label className="field-label" htmlFor="profile-full-name">Full name</label>
                    <input
                      className="text-control"
                      id="profile-full-name"
                      name="full_name"
                      type="text"
                      autoComplete="name"
                      maxLength={255}
                      value={fullName}
                      onChange={(event) => { setFullName(event.target.value); setProfileError('') }}
                      disabled={isSavingProfile}
                      required
                      autoFocus
                    />
                    <p className="profile-password-help">Your name can be up to 255 characters.</p>
                  </div>
                  <div className="profile-edit-actions">
                    <button className="primary-button profile-action-button" type="submit" disabled={isSavingProfile}>
                      {isSavingProfile
                        ? <><LoaderCircle size={17} className="loading-icon" aria-hidden="true" /> Saving…</>
                        : <><Save size={16} aria-hidden="true" /> Save changes</>}
                    </button>
                    <button className="secondary-text-button" type="button" onClick={cancelProfileEdit} disabled={isSavingProfile}>
                      <X size={16} aria-hidden="true" /> Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <div className="profile-details-toolbar">
                    <dl className="profile-details">
                      <div><dt>Full name</dt><dd>{profile.full_name || 'Not provided'}</dd></div>
                      <div><dt>Email address</dt><dd>{profile.email || 'Not provided'}</dd></div>
                      <div><dt>Username</dt><dd>{profile.username || 'Not provided'}</dd></div>
                      {effectiveRole && <div><dt>Role</dt><dd>{effectiveRole}</dd></div>}
                      {selectedMembership && <div><dt>Organization</dt><dd>{selectedMembership.name}</dd></div>}
                    </dl>
                    <button className="secondary-text-button profile-edit-button" type="button" onClick={startProfileEdit}>
                      <Pencil size={15} aria-hidden="true" /> Edit name
                    </button>
                  </div>
                  <p className="profile-readonly-note">
                    {selectedMembership
                      ? 'You can update your full name. Email address, username, role, and organization are read-only.'
                      : 'You can update your full name. Email address, username, and role are read-only.'}
                  </p>
                </>
              )}
            </>
          ) : (
            <p className="profile-empty">Profile information is unavailable.</p>
          )}
        </section>

        <section className="profile-section" aria-labelledby="change-password-title">
          <div className="profile-section-heading">
            <span className="profile-section-icon" aria-hidden="true"><LockKeyhole size={18} /></span>
            <div><h2 id="change-password-title">Change password</h2><p>Use your current password to set a new one.</p></div>
          </div>

          {passwordError && <div className="form-error" role="alert"><AlertCircle size={17} aria-hidden="true" /><span>{passwordError}</span></div>}

          <form className="profile-password-form" onSubmit={submitPasswordChange} noValidate>
            {renderPasswordInput('currentPassword', 'Current Password', 'current', 'current-password')}
            {renderPasswordInput('newPassword', 'New Password', 'next', 'new-password')}
            {renderPasswordInput('confirmPassword', 'Confirm New Password', 'confirm', 'new-password')}
            <button className="primary-button" type="submit" disabled={isSubmitting}>
              {isSubmitting
                ? <><LoaderCircle size={17} className="loading-icon" aria-hidden="true" /> Updating password…</>
                : <><LockKeyhole size={16} aria-hidden="true" /> Change Password</>}
            </button>
          </form>
        </section>
      </section>

      <footer className="org-selection-footer">© {new Date().getFullYear()} KnowBase AI · Secure access for your team</footer>
    </main>
  )
}

export default ProfilePage
