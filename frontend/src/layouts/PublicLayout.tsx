import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ShieldCheck } from 'lucide-react'
import '../styles/tokens.css'
import '../components/ui/ui.css'
import './PublicLayout.css'

type PublicLayoutProps = {
  children: ReactNode
  headerAction?: ReactNode
  skipTargetId?: string
  width?: 'narrow' | 'medium'
}

/**
 * Centered shell for public authentication and company onboarding pages.
 */
export function PublicLayout({
  children,
  headerAction,
  skipTargetId = 'public-main',
  width = 'medium',
}: PublicLayoutProps) {
  return (
    <div className="kb-public-shell">
      <a className="kb-skip-link" href={`#${skipTargetId}`}>
        Skip to main content
      </a>

      <header className="kb-public-header">
        <Link className="kb-public-brand" to="/" aria-label="KnowBase AI sign in">
          <span className="kb-public-brand-mark" aria-hidden="true">KB</span>
          <span>KnowBase AI</span>
        </Link>

        <div className="kb-public-header-right">
          {headerAction ?? (
            <span className="kb-public-secure">
              <ShieldCheck size={15} aria-hidden="true" />
              <span>Secure workspace onboarding</span>
            </span>
          )}
        </div>
      </header>

      <main className="kb-public-main" id={skipTargetId} tabIndex={-1}>
        <div className={`kb-public-panel ${width === 'narrow' ? 'is-narrow' : 'is-medium'}`}>
          {children}
        </div>
      </main>

      <footer className="kb-public-footer">
        <p>© {new Date().getFullYear()} KnowBase AI · Multi-organization knowledge platform</p>
      </footer>
    </div>
  )
}
