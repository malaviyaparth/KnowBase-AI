import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import axios from 'axios'
import { AlertCircle, ArrowLeft, Building2, Check, LoaderCircle, LogOut, UserRound } from 'lucide-react'
import { selectOrganization, type LoginMembership, type LoginResponse, type SelectOrganizationResponse } from '../api/auth.js'

type OrganizationSelectionPageProps = {
  session: LoginResponse
  selectedMembership: LoginMembership | null
  onSelected: (result: SelectOrganizationResponse) => void
  onLogout: () => void
  onProfile: () => void
}

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  return words.slice(0, 2).map((word) => word[0]?.toUpperCase() ?? '').join('') || '?'
}

function getSelectionError(error: unknown): string {
  if (!axios.isAxiosError(error)) {
    return 'We couldn’t select this organization. Please try again.'
  }

  if (!error.response) {
    return 'Unable to reach KnowBase AI. Check your connection and try again.'
  }

  if (error.response.status === 401) {
    return 'Your sign-in has expired. Please return to sign in and try again.'
  }

  if (error.response.status === 403) {
    return 'You no longer have access to this organization. Choose another organization or sign in again.'
  }

  if (error.response.status >= 500) {
    return 'KnowBase AI is temporarily unavailable. Please try again shortly.'
  }

  return 'We couldn’t complete your organization selection. Please try again.'
}

function OrganizationSelectionPage({ session, selectedMembership, onSelected, onLogout, onProfile }: OrganizationSelectionPageProps) {
  const [selectedOrganizationId, setSelectedOrganizationId] = useState(selectedMembership?.organization_id ?? '')
  const [hasCompleted, setHasCompleted] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [isExpired, setIsExpired] = useState(false)
  const [hasSelectionError, setHasSelectionError] = useState(false)

  useEffect(() => {
    document.title = 'Select organization · KnowBase AI'
  }, [])

  const memberships = session.memberships
  const selectedOrganization = memberships.find((membership) => membership.organization_id === selectedOrganizationId)

  const handleContinue = async () => {
    if (!selectedOrganization || isSubmitting || hasCompleted) return

    setIsSubmitting(true)
    setError('')
    setHasSelectionError(false)
    try {
      const result = await selectOrganization(selectedOrganization.organization_id, session.access_token)
      onSelected(result)
      setHasCompleted(true)
    } catch (requestError: unknown) {
      setError(getSelectionError(requestError))
      setHasSelectionError(true)
      if (axios.isAxiosError(requestError) && requestError.response?.status === 401) {
        setIsExpired(true)
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  const isComplete = hasCompleted && Boolean(selectedMembership)

  return (
    <main className="org-selection-shell">
      <header className="org-selection-header">
        <Link className="brand" to="/" aria-label="KnowBase AI home">
          <span className="brand-mark" aria-hidden="true"><Building2 size={18} strokeWidth={2} /></span>
          <span>KnowBase AI</span>
        </Link>
        <div className="org-header-actions">
          <button className="org-logout" type="button" onClick={onProfile} aria-label="My Profile">
            <UserRound size={16} aria-hidden="true" />
            <span>My Profile</span>
          </button>
          <button className="org-logout" type="button" onClick={onLogout} aria-label="Back to sign in">
            <LogOut size={16} aria-hidden="true" />
            <span>Back to sign in</span>
          </button>
        </div>
      </header>

      <section className="org-selection-content" aria-labelledby="org-selection-title">
        <div className="org-selection-intro">
          <p className="org-eyebrow">WORKSPACE ACCESS</p>
          <h1 className="org-selection-title" id="org-selection-title">
            {isComplete ? 'Organization selected' : 'Select your organization'}
          </h1>
          <p className="org-selection-description">
            {isComplete
              ? 'Your organization access is ready.'
              : 'Choose the organization workspace you want to continue to.'}
          </p>
        </div>

        {error && (
          <div className="org-alert" role="alert">
            <AlertCircle size={18} aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {memberships.length === 0 ? (
          <div className="org-empty-state">
            <span className="org-empty-icon" aria-hidden="true"><Building2 size={22} /></span>
            <h2>No organizations available</h2>
            <p>This signed-in account does not have an organization to select.</p>
          </div>
        ) : isComplete && selectedMembership ? (
          <div className="org-complete-state" role="status" aria-live="polite">
            <span className="org-complete-icon" aria-hidden="true"><Check size={22} /></span>
            <div>
              <h2>{selectedMembership.name}</h2>
              <p>Signed in with {selectedMembership.role} access.</p>
              <p className="org-follow-up">Organization selection is complete. The company workspace destination is not implemented in this frontend yet.</p>
              <div className="org-complete-actions">
                <button className="secondary-text-button" type="button" onClick={onProfile}>
                  <UserRound size={15} aria-hidden="true" /> View My Profile
                </button>
                <button className="secondary-text-button" type="button" onClick={() => setHasCompleted(false)}>
                  Switch organization
                </button>
              </div>
            </div>
          </div>
        ) : (
          <fieldset className="org-options" disabled={isSubmitting}>
            <legend className="sr-only">Available organizations</legend>
            {memberships.map((membership) => {
              const isSelected = selectedOrganizationId === membership.organization_id
              return (
                <label
                  className={`org-option${isSelected ? ' is-selected' : ''}`}
                  key={membership.organization_id}
                >
                  <input
                    className="org-radio"
                    type="radio"
                    name="organization"
                    value={membership.organization_id}
                    checked={isSelected}
                    onChange={() => {
                      setSelectedOrganizationId(membership.organization_id)
                      setError('')
                      setHasSelectionError(false)
                    }}
                  />
                  <span className="org-avatar" aria-hidden="true">{initials(membership.name)}</span>
                  <span className="org-option-copy">
                    <span className="org-option-name">{membership.name}</span>
                    <span className="org-option-meta">Access as {membership.role}</span>
                  </span>
                  <span className="org-option-check" aria-hidden="true">
                    {isSelected && <Check size={17} strokeWidth={2.5} />}
                  </span>
                </label>
              )
            })}
          </fieldset>
        )}

        {memberships.length > 0 && !isComplete && (
          <div className="org-selection-actions">
            <button
              className="primary-button org-continue"
              type="button"
              onClick={handleContinue}
              disabled={!selectedOrganization || isSubmitting || isExpired}
            >
              {isSubmitting ? <><LoaderCircle size={17} className="loading-icon" aria-hidden="true" /> Connecting…</> : 'Continue'}
            </button>
            {hasSelectionError && !isExpired && (
              <button className="org-back-link" type="button" onClick={onLogout}>
                <ArrowLeft size={15} aria-hidden="true" /> Return to sign in
              </button>
            )}
          </div>
        )}

        {isExpired && (
          <div className="org-selection-actions">
            <button className="primary-button org-continue" type="button" onClick={onLogout}>
              Return to sign in
            </button>
          </div>
        )}

        {!error && memberships.length === 0 && (
          <button className="org-empty-action" type="button" onClick={onLogout}>Return to sign in</button>
        )}
      </section>

      <footer className="org-selection-footer">© {new Date().getFullYear()} KnowBase AI · Secure access for your team</footer>
    </main>
  )
}

export default OrganizationSelectionPage
