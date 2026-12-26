import type { ReactNode } from 'react'
import { AlertCircle, Inbox, RefreshCw } from 'lucide-react'
import './ui.css'

type ErrorNoticeProps = {
  message: string
  tone?: 'danger' | 'warning'
  onRetry?: () => void
  retryLabel?: string
}

export function ErrorNotice({
  message,
  tone = 'danger',
  onRetry,
  retryLabel = 'Try again',
}: ErrorNoticeProps) {
  return (
    <div className={`kb-notice kb-notice-${tone}`} role="alert">
      <div className="kb-notice-main">
        <AlertCircle size={17} aria-hidden="true" />
        <span>{message}</span>
      </div>
      {onRetry && (
        <button className="kb-btn kb-btn-secondary" type="button" onClick={onRetry}>
          <RefreshCw size={14} aria-hidden="true" />
          <span>{retryLabel}</span>
        </button>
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
