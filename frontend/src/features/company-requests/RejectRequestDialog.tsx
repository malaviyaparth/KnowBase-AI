import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { LoaderCircle, X } from 'lucide-react'
import { isUnauthorizedError, normalizeApiError } from '../../api/errors.js'
import { ErrorNotice } from '../../components/ui/StateNotice.js'
import {
  REJECTION_REASON_MAX_LENGTH,
  rejectCompanyRequest,
  type CompanyRequestItem,
} from './api.js'

type RejectRequestDialogProps = {
  open: boolean
  accessToken: string
  request: CompanyRequestItem
  onClose: () => void
  onRejected: (updated: CompanyRequestItem) => void
  onSessionExpired: () => void
}

export function RejectRequestDialog({
  open,
  accessToken,
  request,
  onClose,
  onRejected,
  onSessionExpired,
}: RejectRequestDialogProps) {
  const [reason, setReason] = useState('')
  const [fieldError, setFieldError] = useState('')
  const [submitError, setSubmitError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  const dialogRef = useRef<HTMLDialogElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const titleId = useId()
  const descId = useId()
  const hintId = useId()
  const errorId = useId()

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    if (open) {
      if (typeof dialog.showModal === 'function') {
        if (!dialog.open) dialog.showModal()
      } else {
        dialog.setAttribute('open', '')
      }
      textareaRef.current?.focus()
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
    setReason('')
    setFieldError('')
    setSubmitError('')
    onClose()
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSubmitting) return

    const trimmed = reason.trim()
    setSubmitError('')

    if (!trimmed) {
      setFieldError('Enter a reason for rejecting this request.')
      textareaRef.current?.focus()
      return
    }

    if (trimmed.length > REJECTION_REASON_MAX_LENGTH) {
      setFieldError(`Rejection reason must be at most ${REJECTION_REASON_MAX_LENGTH} characters.`)
      textareaRef.current?.focus()
      return
    }

    setFieldError('')
    setIsSubmitting(true)
    try {
      const updated = await rejectCompanyRequest(accessToken, request.id, trimmed)
      setReason('')
      onRejected(updated)
    } catch (error) {
      if (isUnauthorizedError(error)) {
        onSessionExpired()
        return
      }
      const normalized = normalizeApiError(
        error,
        'Unable to reject this registration request. Please try again.',
      )
      setSubmitError(normalized.detail ?? normalized.message)
    } finally {
      setIsSubmitting(false)
    }
  }

  const describedBy = fieldError ? `${hintId} ${errorId}` : hintId

  return (
    <dialog
      ref={dialogRef}
      className="kb-dialog"
      aria-labelledby={titleId}
      aria-describedby={descId}
    >
      <div className="kb-dialog-body">
        <div className="kb-dialog-header">
          <div>
            <h2 id={titleId} className="kb-dialog-title">
              Reject registration request
            </h2>
            <p id={descId} className="kb-dialog-description">
              Rejecting <strong>{request.company_name}</strong> notifies{' '}
              <strong>{request.email}</strong> with your reason and permanently deletes uploaded PDF
              documents from storage.
            </p>
          </div>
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

        <form className="kb-reject-form" onSubmit={handleSubmit} noValidate>
          {submitError && <ErrorNotice message={submitError} />}

          <div className="kb-reject-field">
            <label className="kb-filter-label" htmlFor="reject-reason">
              Rejection reason
            </label>
            <span id={hintId} className="kb-reject-hint">
              Required (1–{REJECTION_REASON_MAX_LENGTH} characters). Shared with the applicant by
              email.
            </span>
            <textarea
              ref={textareaRef}
              id="reject-reason"
              name="reason"
              rows={4}
              maxLength={REJECTION_REASON_MAX_LENGTH}
              className="kb-reject-textarea"
              value={reason}
              onChange={(event) => {
                const nextValue = event.target.value
                setReason(nextValue)
                if (fieldError && nextValue.trim()) {
                  setFieldError('')
                }
                if (submitError) {
                  setSubmitError('')
                }
              }}
              aria-invalid={Boolean(fieldError)}
              aria-describedby={describedBy}
              disabled={isSubmitting}
              required
            />
            <div className="kb-reject-meta">
              {fieldError ? (
                <p id={errorId} className="kb-reject-error" role="alert">
                  {fieldError}
                </p>
              ) : (
                <span />
              )}
              <span className="kb-reject-count">
                {reason.length} / {REJECTION_REASON_MAX_LENGTH}
              </span>
            </div>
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
              className="kb-btn kb-btn-danger"
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <>
                  <LoaderCircle size={15} className="loading-icon" aria-hidden="true" />
                  <span>Rejecting…</span>
                </>
              ) : (
                <span>Confirm rejection</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  )
}
