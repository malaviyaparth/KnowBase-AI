import type { ReactNode } from 'react'
import { AlertCircle, CheckCircle2, Inbox, RefreshCw, X } from 'lucide-react'
import './ui.css'

type ErrorNoticeProps = {
  message: string
  tone?: 'danger' | 'warning' | 'success'
  onRetry?: () => void
  retryLabel?: string
  onDismiss?: () => void
}

export function ErrorNotice({
  message,
  tone = 'danger',
  onRetry,
  retryLabel = 'Try again',
  onDismiss,
}: ErrorNoticeProps) {
  const isSuccess = tone === 'success'
  return (
    <div
      className={`kb-notice kb-notice-${tone}`}
      role={isSuccess ? 'status' : 'alert'}
    >
      <div className="kb-notice-main">
        {isSuccess
          ? <CheckCircle2 size={17} aria-hidden="true" />
          : <AlertCircle size={17} aria-hidden="true" />}
        <span>{message}</span>
      </div>
      {(onRetry || onDismiss) && (
        <div className="kb-notice-actions">
          {onRetry && (
            <button className="kb-btn kb-btn-secondary kb-btn-sm" type="button" onClick={onRetry}>
              <RefreshCw size={14} aria-hidden="true" />
              <span>{retryLabel}</span>
            </button>
          )}
          {onDismiss && (
            <button
              className="kb-btn kb-btn-ghost kb-btn-sm"
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss notice"
            >
              <X size={15} aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </div>
  )
}

type EmptyStateProps = {
  icon?: ReactNode
  title: string
  description: string
  action?: ReactNode
}

export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="kb-empty">
      <span className="kb-empty-icon" aria-hidden="true">
        {icon ?? <Inbox size={20} />}
      </span>
      <h3 className="kb-empty-title">{title}</h3>
      <p className="kb-empty-copy">{description}</p>
      {action}
    </div>
  )
}
