import { useEffect, useId, useRef } from 'react'
import { LoaderCircle, X } from 'lucide-react'
import { ErrorNotice } from './StateNotice.js'
import './ui.css'

type ConfirmDialogProps = {
  open: boolean
  title: string
  description: string
  confirmLabel: string
  cancelLabel?: string
  tone?: 'primary' | 'danger'
  isPending?: boolean
  errorMessage?: string | null
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancel',
  tone = 'primary',
  isPending = false,
  errorMessage,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const cancelButtonRef = useRef<HTMLButtonElement>(null)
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
      if (tone === 'danger') {
        cancelButtonRef.current?.focus()
      }
    } else if (typeof dialog.close === 'function') {
      if (dialog.open) dialog.close()
    } else {
      dialog.removeAttribute('open')
    }
  }, [open, tone])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    const handleCancel = (event: Event) => {
      event.preventDefault()
      if (!isPending) {
        onCancel()
      }
    }

    dialog.addEventListener('cancel', handleCancel)
    return () => dialog.removeEventListener('cancel', handleCancel)
  }, [isPending, onCancel])

  if (!open) return null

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
            {title}
          </h2>
          <button
            type="button"
            className="kb-dialog-close"
            aria-label="Close dialog"
            onClick={onCancel}
            disabled={isPending}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <p id={descId} className="kb-dialog-description">
          {description}
        </p>

        {errorMessage && <ErrorNotice message={errorMessage} />}

        <div className="kb-dialog-actions">
          <button
            ref={cancelButtonRef}
            type="button"
            className="kb-btn kb-btn-secondary"
            onClick={onCancel}
            disabled={isPending}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`kb-btn ${tone === 'danger' ? 'kb-btn-danger' : 'kb-btn-primary'}`}
            onClick={onConfirm}
            disabled={isPending}
          >
            {isPending ? (
              <>
                <LoaderCircle size={15} className="loading-icon" aria-hidden="true" />
                <span>Working…</span>
              </>
            ) : (
              confirmLabel
            )}
          </button>
        </div>
      </div>
    </dialog>
  )
}
