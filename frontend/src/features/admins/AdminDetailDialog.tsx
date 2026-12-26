import { useEffect, useId, useRef, useState } from 'react'
import { LoaderCircle, X } from 'lucide-react'
import { isUnauthorizedError, normalizeApiError } from '../../api/errors.js'
import { ErrorNotice } from '../../components/ui/StateNotice.js'
import { StatusBadge } from '../../components/ui/StatusBadge.js'
import { formatDashboardDate } from '../platform/formatters.js'
import { getAdminDetail, type AdminListItem } from './api.js'

type AdminDetailDialogProps = {
  adminId: string
  includeDeleted: boolean
  accessToken: string
  onClose: () => void
  onSessionExpired: () => void
}

export function AdminDetailDialog({
  adminId,
  includeDeleted,
  accessToken,
  onClose,
  onSessionExpired,
}: AdminDetailDialogProps) {
  const [admin, setAdmin] = useState<AdminListItem | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [reloadCount, setReloadCount] = useState(0)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal()
    } else {
      dialog.setAttribute('open', '')
    }
    closeButtonRef.current?.focus()

    return () => {
      if (typeof dialog.close === 'function') {
        if (dialog.open) dialog.close()
      } else {
        dialog.removeAttribute('open')
      }
    }
  }, [])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    const handleCancel = (event: Event) => {
      event.preventDefault()
      onClose()
    }

    dialog.addEventListener('cancel', handleCancel)
    return () => dialog.removeEventListener('cancel', handleCancel)
  }, [onClose])

  useEffect(() => {
    const controller = new AbortController()
    let active = true

    getAdminDetail(accessToken, adminId, includeDeleted, controller.signal)
      .then((item) => {
        if (active) setAdmin(item)
      })
      .catch((error: unknown) => {
        if (!active || controller.signal.aborted) return
        if (isUnauthorizedError(error)) {
          onSessionExpired()
          return
        }
        setErrorMessage(normalizeApiError(error, 'We couldn’t load admin details.').message)
      })
      .finally(() => {
        if (active) setIsLoading(false)
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [accessToken, adminId, includeDeleted, onSessionExpired, reloadCount])

  const handleRetry = () => {
    setIsLoading(true)
    setErrorMessage(null)
    setReloadCount((count) => count + 1)
  }

  return (
    <dialog ref={dialogRef} className="kb-dialog" aria-labelledby={titleId}>
      <div className="kb-dialog-body">
        <div className="kb-dialog-header">
          <h2 id={titleId} className="kb-dialog-title">
            Admin Account Details
          </h2>
          <button
            ref={closeButtonRef}
            type="button"
            className="kb-dialog-close"
            aria-label="Close dialog"
            onClick={onClose}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {isLoading ? (
          <div className="admin-detail-loading" role="status">
            <LoaderCircle size={17} className="loading-icon" aria-hidden="true" />
            <span>Loading admin details…</span>
          </div>
        ) : errorMessage ? (
          <ErrorNotice message={errorMessage} onRetry={handleRetry} />
        ) : admin ? (
          <dl className="admin-detail-list">
            <div>
              <dt>Full name</dt>
              <dd>{admin.full_name}</dd>
            </div>
            <div>
              <dt>Username</dt>
              <dd>@{admin.username}</dd>
            </div>
            <div>
              <dt>Email address</dt>
              <dd>{admin.email}</dd>
            </div>
            <div>
              <dt>Role</dt>
              <dd>{admin.role ?? 'Admin'}</dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd>
                {admin.deleted_at ? (
                  <StatusBadge label="Deleted" tone="danger" />
                ) : admin.is_active ? (
                  <StatusBadge label="Active" tone="success" />
                ) : (
                  <StatusBadge label="Inactive" tone="warning" />
                )}
              </dd>
            </div>
            <div>
              <dt>Last sign in</dt>
              <dd>{admin.last_login_at ? formatDashboardDate(admin.last_login_at) : 'Never'}</dd>
            </div>
            <div>
              <dt>Created</dt>
              <dd>{formatDashboardDate(admin.created_at)}</dd>
            </div>
            <div>
              <dt>Last updated</dt>
              <dd>{formatDashboardDate(admin.updated_at)}</dd>
            </div>
            {admin.deleted_at && (
              <div>
                <dt>Deleted at</dt>
                <dd>{formatDashboardDate(admin.deleted_at)}</dd>
              </div>
            )}
          </dl>
        ) : null}

        <div className="kb-dialog-actions">
          <button type="button" className="kb-btn kb-btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </dialog>
  )
}
