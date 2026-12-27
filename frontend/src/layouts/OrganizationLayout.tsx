import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import {
  BookOpen,
  Building2,
  ClipboardList,
  LayoutDashboard,
  LogOut,
  Menu,
  UserRound,
  Users,
  X,
} from 'lucide-react'
import type { CompanyRole } from '../features/company-dashboard/api.js'
import '../styles/tokens.css'
import '../components/ui/ui.css'
import './OrganizationLayout.css'

type OrganizationLayoutProps = {
  role: CompanyRole
  organizationName: string
  userFullName: string
  onLogout: () => void
  onSwitchOrganization?: () => void
  children: ReactNode
}

type NavItem = {
  label: string
  icon: typeof LayoutDashboard
  to?: string
  upcoming?: boolean
}

function getNavItems(role: CompanyRole): NavItem[] {
  const items: NavItem[] = [{ label: 'Dashboard', icon: LayoutDashboard, to: '/org' }]
  if (role !== 'Employee') {
    items.push(
      { label: 'Departments', icon: Building2, to: '/org/departments', upcoming: true },
      { label: 'Members', icon: Users, to: '/org/members', upcoming: true },
      { label: 'Invitations', icon: ClipboardList, to: '/org/invitations', upcoming: true },
    )
  }
  return items
}

function Navigation({
  items,
  currentPath,
  onNavigate,
}: {
  items: NavItem[]
  currentPath: string
  onNavigate?: () => void
}) {
  return (
    <ul className="organization-nav-list">
      {items.map((item) => {
        const Icon = item.icon
        return (
          <li key={item.label}>
            {item.upcoming ? (
              <span className="organization-nav-link organization-nav-link-disabled" aria-disabled="true">
                <span className="organization-nav-main"><Icon size={17} aria-hidden="true" /><span>{item.label}</span></span>
                <span className="organization-nav-tag">Coming soon</span>
              </span>
            ) : (
              <Link
                to={item.to ?? '/org'}
                className="organization-nav-link"
                aria-current={currentPath === item.to ? 'page' : undefined}
                onClick={onNavigate}
              >
                <span className="organization-nav-main"><Icon size={17} aria-hidden="true" /><span>{item.label}</span></span>
              </Link>
            )}
          </li>
        )
      })}
    </ul>
  )
}

export function OrganizationLayout({
  role,
  organizationName,
  userFullName,
  onLogout,
  onSwitchOrganization,
  children,
}: OrganizationLayoutProps) {
  const location = useLocation()
  const [isDrawerOpen, setIsDrawerOpen] = useState(false)
  const drawerRef = useRef<HTMLDialogElement>(null)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const navItems = getNavItems(role)

  const closeDrawer = () => {
    const dialog = drawerRef.current
    if (dialog) {
      if (typeof dialog.close === 'function' && dialog.open) dialog.close()
      else dialog.removeAttribute('open')
    }
    setIsDrawerOpen(false)
    menuButtonRef.current?.focus()
  }

  const openDrawer = () => {
    const dialog = drawerRef.current
    setIsDrawerOpen(true)
    if (dialog) {
      if (typeof dialog.showModal === 'function') {
        if (!dialog.open) dialog.showModal()
      } else dialog.setAttribute('open', '')
    }
    requestAnimationFrame(() => closeButtonRef.current?.focus())
  }

  useEffect(() => {
    const dialog = drawerRef.current
    if (!dialog) return
    const handleCancel = (event: Event) => {
      event.preventDefault()
      closeDrawer()
    }
    dialog.addEventListener('cancel', handleCancel)
    return () => dialog.removeEventListener('cancel', handleCancel)
  }, [])

  return (
    <div className="organization-shell">
      <a className="kb-skip-link" href="#page-heading">Skip to main content</a>
      <aside className="organization-sidebar" aria-label="Organization workspace sidebar">
        <div>
          <div className="organization-brand-block">
            <Link className="brand" to="/org" aria-label="KnowBase AI organization dashboard">
              <span className="brand-mark" aria-hidden="true"><BookOpen size={19} strokeWidth={2.1} /></span>
              <span>KnowBase AI</span>
            </Link>
            <p className="organization-brand-subtitle">Organization workspace</p>
          </div>
          <nav className="organization-nav" aria-label="Organization">
            <Navigation items={navItems} currentPath={location.pathname} />
          </nav>
        </div>
        <div className="organization-sidebar-footer">
          <Link to="/profile" className="organization-nav-link" aria-current={location.pathname === '/profile' ? 'page' : undefined}>
            <span className="organization-nav-main"><UserRound size={17} aria-hidden="true" /><span>Profile</span></span>
          </Link>
        </div>
      </aside>

      <div className="organization-workspace">
        <header className="organization-topbar">
          <div className="organization-topbar-left">
            <button
              ref={menuButtonRef}
              type="button"
              className="organization-menu-btn"
              aria-label="Open navigation menu"
              aria-expanded={isDrawerOpen}
              aria-controls="organization-nav-drawer"
              onClick={openDrawer}
            ><Menu size={19} aria-hidden="true" /></button>
            <span className="organization-context"><Building2 size={15} aria-hidden="true" /><span>{organizationName}</span></span>
          </div>
          <div className="organization-topbar-right">
            <span className="organization-user-name" title={userFullName}>{userFullName}</span>
            {onSwitchOrganization && (
              <button className="organization-topbar-action organization-switch-action" type="button" onClick={onSwitchOrganization}>
                <Building2 size={16} aria-hidden="true" /><span className="organization-action-text">Switch organization</span>
              </button>
            )}
            <Link className="organization-topbar-action" to="/profile" aria-label="My Profile">
              <UserRound size={16} aria-hidden="true" /><span className="organization-action-text">Profile</span>
            </Link>
            <button className="organization-topbar-action" type="button" onClick={onLogout} aria-label="Sign out">
              <LogOut size={16} aria-hidden="true" /><span className="organization-action-text">Sign out</span>
            </button>
          </div>
        </header>
        <main id="main-content" className="organization-main">{children}</main>
      </div>

      <dialog
        ref={drawerRef}
        id="organization-nav-drawer"
        className="organization-drawer"
        aria-label="Organization navigation"
        onClick={(event) => { if (event.target === drawerRef.current) closeDrawer() }}
      >
        <div className="organization-drawer-sheet">
          <div>
            <div className="organization-drawer-header">
              <Link className="brand" to="/org" onClick={closeDrawer} aria-label="KnowBase AI organization dashboard">
                <span className="brand-mark" aria-hidden="true"><BookOpen size={19} strokeWidth={2.1} /></span><span>KnowBase AI</span>
              </Link>
              <button ref={closeButtonRef} type="button" className="organization-drawer-close" aria-label="Close navigation menu" onClick={closeDrawer}>
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <nav className="organization-nav" aria-label="Mobile organization">
              <Navigation items={navItems} currentPath={location.pathname} onNavigate={closeDrawer} />
            </nav>
          </div>
          <Link to="/profile" className="organization-nav-link" onClick={closeDrawer}>
            <span className="organization-nav-main"><UserRound size={17} aria-hidden="true" /><span>Profile</span></span>
          </Link>
        </div>
      </dialog>
    </div>
  )
}
