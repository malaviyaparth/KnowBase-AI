import { MemoryRouter } from 'react-router-dom'
import { AxiosError, AxiosHeaders } from 'axios'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from '../../api/axios.js'
import type { LoginMembership, LoginUser } from '../../api/auth.js'
import CompanyDashboardPage from './CompanyDashboardPage.js'

vi.mock('../../api/axios.js', () => ({ default: { get: vi.fn() } }))

const mockedGet = vi.mocked(api.get)
const user: LoginUser = {
  id: 'user-1', username: 'member', email: 'member@acme.test', full_name: 'Riley Member',
  role: null, organization_id: null, department_id: null,
}

function membership(role: string, departmentId: string | null = null): LoginMembership {
  return { organization_id: 'org-1', name: 'Acme Research', role, department_id: departmentId }
}

function makeAxiosError(status: number, detail = 'Service unavailable'): AxiosError {
  const headers = new AxiosHeaders()
  return new AxiosError(`HTTP ${status}`, AxiosError.ERR_BAD_REQUEST, undefined, undefined, {
    status, statusText: String(status), headers, config: { headers }, data: { detail },
  })
}

function mockStats({ departments = 4, members = 18, invitations = 3 } = {}) {
  mockedGet.mockImplementation(async (url) => {
    if (url === '/api/departments') return { data: { items: [], total: departments, page: 1, page_size: 1 } }
    if (url === '/api/members') return { data: { items: [], total: members, page: 1, page_size: 1 } }
    if (url === '/api/members/invitations') return { data: { items: [], total: invitations, page: 1, page_size: 1 } }
    if (url === '/api/departments/dept-1') return { data: { name: 'Engineering' } }
    throw new Error(`Unexpected GET ${url}`)
  })
}

function renderDashboard(
  role: string,
  departmentId: string | null = null,
  onLogout = vi.fn(),
  onSessionExpired = vi.fn(),
  onSwitchOrganization = vi.fn(),
) {
  return render(
    <MemoryRouter initialEntries={['/org']}>
      <CompanyDashboardPage
        accessToken="company-token"
        user={user}
        membership={membership(role, departmentId)}
        onLogout={onLogout}
        onSwitchOrganization={onSwitchOrganization}
        onSessionExpired={onSessionExpired}
      />
    </MemoryRouter>,
  )
}

describe('CompanyDashboardPage (Module 14)', () => {
  beforeEach(() => vi.resetAllMocks())

  it('shows organization, owner identity, real organization totals, and workspace navigation', async () => {
    const user = userEvent.setup()
    const onLogout = vi.fn()
    const onSwitchOrganization = vi.fn()
    mockStats()
    renderDashboard('CompanyOwner', null, onLogout, vi.fn(), onSwitchOrganization)

    expect((await screen.findAllByText('Acme Research')).length).toBeGreaterThan(0)
    expect(screen.getByRole('heading', { name: 'Welcome, Riley Member' })).toBeInTheDocument()
    expect(screen.getByText('Company Owner')).toBeInTheDocument()
    expect(screen.getByText('Not assigned')).toBeInTheDocument()
    expect(screen.getByText('18')).toBeInTheDocument()
    expect(screen.getByText('4')).toBeInTheDocument()
    expect(screen.getByText('3')).toBeInTheDocument()

    expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Departments' })).toHaveAttribute('href', '/org/departments')
    expect(screen.getByRole('link', { name: 'Members' })).toHaveAttribute('href', '/org/members')
    expect(screen.getByRole('link', { name: 'Invitations' })).toHaveAttribute('href', '/org/invitations')

    const topbar = screen.getByRole('banner')
    expect(within(topbar).queryByRole('link', { name: /profile/i })).not.toBeInTheDocument()
    const sidebar = screen.getByRole('complementary', { name: 'Organization workspace sidebar' })
    expect(within(sidebar).getByRole('link', { name: 'Profile' })).toHaveAttribute('href', '/profile')
    expect(document.title).toBe('Acme Research Dashboard · KnowBase AI')

    await user.click(within(topbar).getByRole('button', { name: 'Switch organization' }))
    expect(onSwitchOrganization).toHaveBeenCalledOnce()
    await user.click(within(topbar).getByRole('button', { name: 'Sign out' }))
    expect(onLogout).toHaveBeenCalledOnce()

    const menuButton = screen.getByRole('button', { name: 'Open navigation menu' })
    await user.click(menuButton)
    expect(menuButton).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getAllByRole('link', { name: 'Profile' })).toHaveLength(2)
    await user.click(screen.getByRole('button', { name: 'Close navigation menu' }))
    expect(menuButton).toHaveAttribute('aria-expanded', 'false')
  })

  it('shows HR statistics as employee-scoped rather than organization-wide member data', async () => {
    mockStats({ departments: 7, members: 6, invitations: 2 })
    renderDashboard('HR')
    expect(await screen.findByText('Employees')).toBeInTheDocument()
    expect(screen.getByText('Employees in your access scope')).toBeInTheDocument()
    expect(screen.getByText('Employee invitations in your access scope')).toBeInTheDocument()
    expect(mockedGet).toHaveBeenCalledWith('/api/members', expect.objectContaining({
      params: { page: 1, page_size: 1 },
    }))
  })

  it('uses Manager department context and backend-limited counts', async () => {
    mockStats({ departments: 1, members: 2, invitations: 1 })
    renderDashboard('Manager', 'dept-1')
    expect(await screen.findByText('Engineering')).toBeInTheDocument()
    expect(screen.getByText('Your department')).toBeInTheDocument()
    expect(screen.getByText('Employees in your department')).toBeInTheDocument()
    expect(mockedGet).toHaveBeenCalledWith('/api/departments/dept-1', expect.objectContaining({
      headers: { Authorization: 'Bearer company-token' },
    }))
  })

  it('renders Employee context and makes no department, member, or invitation calls', async () => {
    renderDashboard('Employee', 'dept-emp')
    expect(await screen.findByText('Your personal workspace')).toBeInTheDocument()
    expect(screen.getByText(/Department, member, and invitation data is not available/i)).toBeInTheDocument()
    expect(screen.getByText('Employee')).toBeInTheDocument()
    expect(screen.getByText('Assigned department')).toBeInTheDocument()
    expect(screen.queryByText('Departments')).not.toBeInTheDocument()
    expect(screen.queryByText('Members')).not.toBeInTheDocument()
    expect(screen.queryByText('Invitations')).not.toBeInTheDocument()
    expect(mockedGet).not.toHaveBeenCalled()
  })

  it('shows loading, empty, and retryable failure states', async () => {
    let resolveDepartments: ((value: { data: { total: number } }) => void) | undefined
    mockedGet.mockImplementation((url) => {
      if (url === '/api/departments') return new Promise((resolve) => { resolveDepartments = resolve })
      return Promise.resolve({ data: { total: 0 } })
    })
    const view = renderDashboard('CompanyOwner')
    expect(screen.getByLabelText('Loading organization dashboard')).toBeInTheDocument()
    resolveDepartments?.({ data: { total: 0 } })
    await waitFor(() => expect(screen.getByText('Your workspace is just getting started')).toBeInTheDocument())
    view.unmount()

    const user = userEvent.setup()
    mockedGet.mockRejectedValue(makeAxiosError(500, 'Temporarily unavailable'))
    renderDashboard('CompanyOwner')
    expect(await screen.findByRole('alert')).toHaveTextContent(/temporarily unavailable/i)
    mockedGet.mockImplementation(async () => ({ data: { total: 0 } }))
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Your workspace is just getting started')).toBeInTheDocument()
  })

  it('expires the session on 401 without treating 403 as logout', async () => {
    const onSessionExpired = vi.fn()
    mockedGet.mockRejectedValue(makeAxiosError(401))
    renderDashboard('CompanyOwner', null, vi.fn(), onSessionExpired)
    await waitFor(() => expect(onSessionExpired).toHaveBeenCalledTimes(1))

    mockedGet.mockRejectedValue(makeAxiosError(403, 'Forbidden'))
    renderDashboard('HR', null, vi.fn(), onSessionExpired)
    expect(await screen.findByRole('alert')).toHaveTextContent(/permission to view this organization dashboard/i)
    expect(onSessionExpired).toHaveBeenCalledTimes(1)
  })
})
