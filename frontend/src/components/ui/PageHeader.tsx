import type { ReactNode } from 'react'
import './ui.css'

type PageHeaderProps = {
  eyebrow?: string
  title: string
  description?: string
  actions?: ReactNode
  headingId?: string
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  headingId = 'page-heading',
}: PageHeaderProps) {
  return (
    <div className="kb-page-header">
      <div className="kb-page-header-copy">
        {eyebrow && <p className="kb-page-eyebrow">{eyebrow}</p>}
        <h1 className="kb-page-title" id={headingId} tabIndex={-1}>
          {title}
        </h1>
        {description && <p className="kb-page-description">{description}</p>}
      </div>
      {actions && <div className="kb-page-actions">{actions}</div>}
    </div>
  )
}
