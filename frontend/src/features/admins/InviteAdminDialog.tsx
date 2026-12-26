import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { LoaderCircle, Mail, X } from 'lucide-react'
import { isUnauthorizedError, normalizeApiError } from '../../api/errors.js'
import { ErrorNotice } from '../../components/ui/StateNotice.js'
import { createAdminInvitation, type AdminInvitationItem } from './api.js'

type InviteAdminDialogProps = {
  open: boolean
  accessToken: string
  onClose: () => void
  onInvited: (invitation: AdminInvitationItem) => void
  onSessionExpired: () => void
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function InviteAdminDialog({
  open,
  accessToken,
  onClose,
  onInvited,
  onSessionExpired,
}: InviteAdminDialogProps) {
  const [email, setEmail] = useState('')
  const [fieldError, setFieldError] = useState('')
  const [formError, setFormError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const titleId = useId()
  const descId = useId()

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    if (open) {
      if (typeof dialog.showModal === 'function') {
        if (!dialog.open) dialog.showModal()
      } else {
        dialog.setAttribute('open', '')
      }
      inputRef.current?.focus()
    } else if (typeof dialog.close === 'function') {
      if (dialog.open) dialog.close()
    } else {
      dialog.removeAttribute('open')
    }
  }, [open])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    const handleCancel = (event: Event) => {
      event.preventDefault()
      if (!isSubmitting) {
        onClose()
      }
    }

    dialog.addEventListener('cancel', handleCancel)
    return () => dialog.removeEventListener('cancel', handleCancel)
  }, [isSubmitting, onClose])

  if (!open) return null

  const handleClose = () => {
    if (isSubmitting) return
    setEmail('')
    setFieldError('')
    setFormError('')
    onClose()
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSubmitting) return

    const normalizedEmail = email.trim()
    setFormError('')

    if (!normalizedEmail) {
      setFieldError('Enter an email address.')
      inputRef.current?.focus()
      return
    }

    if (!EMAIL_PATTERN.test(normalizedEmail)) {
      setFieldError('Enter a valid email address.')
      inputRef.current?.focus()
      return
    }

    setFieldError('')
    setIsSubmitting(true)
    try {
      const invitation = await createAdminInvitation(accessToken, normalizedEmail)
      setEmail('')
      setFieldError('')
      setFormError('')
      onInvited(invitation)
    } catch (error: unknown) {
      if (isUnauthorizedError(error)) {
        onSessionExpired()
        return
      }
      const normalized = normalizeApiError(error, 'We couldn’t send this invitation. Please try again.')
      setFormError(normalized.message)
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="kb-dialog"
      aria-labelledby={titleId}
      aria-describedby={descId}
    >
      <div className="kb-dialog-body">
        <div className="kb-dialog-header">
          <h2 id={titleId} className="kb-dialog-title">
            Invite Platform Admin
          </h2>
          <button
            type="button"
            className="kb-dialog-close"
            aria-label="Close dialog"
            onClick={handleClose}
            disabled={isSubmitting}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <p id={descId} className="kb-dialog-description">
          Send a one-time activation link by email. The Admin account is created only after the recipient completes setup.
        </p>

        <form className="admin-invite-form" onSubmit={handleSubmit} noValidate>
          {formError && <ErrorNotice message={formError} />}

          <div className="field">
            <label className="field-label" htmlFor="invite-admin-email">
              Email address
            </label>
            <input
              ref={inputRef}
              className="text-control"
              id="invite-admin-email"
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="admin@company.com"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value)
                setFieldError('')
                setFormError('')
              }}
              aria-invalid={Boolean(fieldError)}
              aria-describedby={fieldError ? 'invite-admin-email-error' : undefined}
              disabled={isSubmitting}
              required
            />
            {fieldError && (
              <p className="field-error" id="invite-admin-email-error">
                {fieldError}
              </p>
            )}
          </div>

          <div className="kb-dialog-actions">
            <button
              type="button"
              className="kb-btn kb-btn-secondary"
              onClick={handleClose}
              disabled={isSubmitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="kb-btn kb-btn-primary"
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <>
                  <LoaderCircle size={15} className="loading-icon" aria-hidden="true" />
                  <span>Sending…</span>
                </>
              ) : (
                <>
                  <Mail size={15} aria-hidden="true" />
                  <span>Send Invitation</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  )
}
