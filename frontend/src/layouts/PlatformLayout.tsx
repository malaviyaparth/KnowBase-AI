import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import {
  BookOpen,
  Building2,
  ClipboardList,
  LayoutDashboard,
  LogOut,
  Menu,
  Shield,
  UserRound,
  Users,
  X,
} from 'lucide-react'
import '../styles/tokens.css'
import '../components/ui/ui.css'
import './PlatformLayout.css'

export type PlatformRole = 'SuperAdmin' | 'Admin'

type PlatformNavItem = {
  id: string
  label: string
  to?: string
  icon: typeof LayoutDashboard
  roles: PlatformRole[]
  implemented: boolean
}

const PLATFORM_NAV_ITEMS: PlatformNavItem[] = [
  {
    id: 'superadmin-dashboard',
    label: 'Dashboard',
    to: '/platform/superadmin',
    icon: LayoutDashboard,
    roles: ['SuperAdmin'],
    implemented: true,
  },
  {
    id: 'admin-dashboard',
    label: 'Dashboard',
    to: '/platform/admin',
    icon: LayoutDashboard,
    roles: ['Admin'],
    implemented: true,
  },
  {
    id: 'admin-management',
    label: 'Admin Management',
    to: '/platform/admins',
    icon: Users,
    roles: ['SuperAdmin'],
    implemented: true,
  },
  {
    id: 'registration-requests',
    label: 'Registration Requests',
    to: '/platform/requests',
    icon: ClipboardList,
    roles: ['SuperAdmin', 'Admin'],
    implemented: true,
  },
  {
    id: 'organizations',
    label: 'Organizations',
    to: '/platform/organizations',
    icon: Building2,
    roles: ['SuperAdmin', 'Admin'],
    implemented: false,
  },
]

type PlatformLayoutProps = {
  role: PlatformRole
  userFullName: string
  onLogout: () => void
  children: ReactNode
}

function PlatformNavList({
  items,
  currentPath,
  onNavigate,
}: {
  items: PlatformNavItem[]
  currentPath: string
  onNavigate?: () => void
}) {
  return (
    <ul className="platform-nav-list">
      {items.map((item) => {
        const Icon = item.icon
        if (!item.implemented || !item.to) {
          return (
            <li key={item.id}>
              <button
                type="button"
                className="platform-nav-link"
                aria-disabled="true"
                title={`${item.label} is scheduled in an upcoming module`}
              >
                <span className="platform-nav-link-main">
                  <Icon size={17} aria-hidden="true" />
                  <span>{item.label}</span>
                </span>
                <span className="platform-nav-tag">Upcoming</span>
              </button>
            </li>
          )
        }

        const isCurrent = currentPath === item.to || currentPath.startsWith(`${item.to}/`)
        return (
          <li key={item.id}>
            <Link
              to={item.to}
              className="platform-nav-link"
              aria-current={isCurrent ? 'page' : undefined}
              onClick={onNavigate}
            >
              <span className="platform-nav-link-main">
                <Icon size={17} aria-hidden="true" />
                <span>{item.label}</span>
              </span>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}

export function PlatformLayout({
  role,
  userFullName,
  onLogout,
  children,
}: PlatformLayoutProps) {
  const location = useLocation()
  const [isDrawerOpen, setIsDrawerOpen] = useState(false)
  const drawerRef = useRef<HTMLDialogElement>(null)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)

  const navItems = PLATFORM_NAV_ITEMS.filter((item) => item.roles.includes(role))
  const homePath = role === 'SuperAdmin' ? '/platform/superadmin' : '/platform/admin'

  const closeDrawer = () => {
    const dialog = drawerRef.current
    if (dialog) {
      if (typeof dialog.close === 'function' && dialog.open) {
        dialog.close()
      } else {
        dialog.removeAttribute('open')
      }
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
      } else {
        dialog.setAttribute('open', '')
      }
    }
    requestAnimationFrame(() => {
      closeButtonRef.current?.focus()
    })
  }

  useEffect(() => {
    const dialog = drawerRef.current
    if (!dialog) return

    const handleCancel = (event: Event) => {
      event.preventDefault()
      setIsDrawerOpen(false)
      if (typeof dialog.close === 'function' && dialog.open) {
        dialog.close()
      } else {
        dialog.removeAttribute('open')
      }
      menuButtonRef.current?.focus()
    }

    dialog.addEventListener('cancel', handleCancel)
    return () => dialog.removeEventListener('cancel', handleCancel)
  }, [])

  return (
    <div className="platform-shell">
      <a className="kb-skip-link" href="#page-heading">
        Skip to main content
      </a>

      <aside className="platform-sidebar" aria-label="Platform sidebar">
        <div>
          <div className="platform-brand-block">
            <Link className="brand" to={homePath} aria-label="KnowBase AI platform dashboard">
              <span className="brand-mark" aria-hidden="true">
                <BookOpen size={19} strokeWidth={2.1} />
              </span>
              <span>KnowBase AI</span>
            </Link>
            <p className="platform-brand-subtitle">Platform Administration</p>
          </div>

          <nav className="platform-nav" aria-label="Platform">
            <PlatformNavList items={navItems} currentPath={location.pathname} />
          </nav>
        </div>

        <div className="platform-sidebar-footer">
          <Link
            to="/profile"
            className="platform-nav-link"
            aria-current={location.pathname === '/profile' ? 'page' : undefined}
          >
            <span className="platform-nav-link-main">
              <UserRound size={17} aria-hidden="true" />
              <span>My Profile</span>
            </span>
          </Link>
        </div>
      </aside>

      <div className="platform-workspace">
        <header className="platform-topbar">
          <div className="platform-topbar-left">
            <button
              ref={menuButtonRef}
              type="button"
              className="platform-menu-btn"
              aria-label="Open navigation menu"
              aria-expanded={isDrawerOpen}
              aria-controls="platform-nav-drawer"
              onClick={openDrawer}
            >
              <Menu size={19} aria-hidden="true" />
            </button>
            <span className="platform-context-pill">
              <Shield size={13} aria-hidden="true" />
              <span>Platform · {role}</span>
            </span>
          </div>

          <div className="platform-topbar-right">
            <span className="platform-user-name" title={userFullName}>
              {userFullName}
            </span>
            <Link className="platform-topbar-action" to="/profile" aria-label="My Profile">
              <UserRound size={16} aria-hidden="true" />
              <span className="platform-action-text">My Profile</span>
            </Link>
            <button
              type="button"
              className="platform-topbar-action"
              onClick={onLogout}
              aria-label="Sign out"
            >
              <LogOut size={16} aria-hidden="true" />
              <span className="platform-action-text">Sign out</span>
            </button>
          </div>
        </header>

        <main id="main-content" className="platform-main">
          {children}
        </main>
      </div>

      <dialog
        ref={drawerRef}
        id="platform-nav-drawer"
        className="platform-drawer"
        aria-label="Platform navigation"
        onClick={(event) => {
          if (event.target === drawerRef.current) {
            closeDrawer()
          }
        }}
      >
        <div className="platform-drawer-sheet">
          <div>
            <div className="platform-drawer-header">
              <Link
                className="brand"
                to={homePath}
                onClick={closeDrawer}
                aria-label="KnowBase AI platform dashboard"
              >
                <span className="brand-mark" aria-hidden="true">
                  <BookOpen size={19} strokeWidth={2.1} />
                </span>
                <span>KnowBase AI</span>
              </Link>
              <button
                ref={closeButtonRef}
                type="button"
                className="platform-drawer-close"
                aria-label="Close navigation menu"
                onClick={closeDrawer}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <nav className="platform-nav" aria-label="Mobile platform">
              <PlatformNavList
                items={navItems}
                currentPath={location.pathname}
                onNavigate={closeDrawer}
              />
            </nav>
          </div>

          <div className="platform-sidebar-footer">
            <Link
              to="/profile"
              className="platform-nav-link"
              aria-current={location.pathname === '/profile' ? 'page' : undefined}
              onClick={closeDrawer}
            >
              <span className="platform-nav-link-main">
                <UserRound size={17} aria-hidden="true" />
                <span>My Profile</span>
              </span>
            </Link>
          </div>
        </div>
      </dialog>
    </div>
  )
}
