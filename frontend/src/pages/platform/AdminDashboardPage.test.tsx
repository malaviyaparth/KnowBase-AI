import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AxiosError, AxiosHeaders } from 'axios'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from '../../api/axios.js'
import type { LoginUser } from '../../api/auth.js'
import AdminDashboardPage from './AdminDashboardPage.js'

vi.mock('../../api/axios.js', () => ({
  default: {
    get: vi.fn(),
  },
}))

const mockedGet = vi.mocked(api.get)

const adminUser: LoginUser = {
  id: 'admin-1',
  username: 'platform_admin',
  email: 'admin@knowbase.ai',
  full_name: 'Maya Admin',
  role: 'Admin',
  organization_id: null,
  department_id: null,
}

function makeAxiosError(status: number, detail?: string): AxiosError {
  const headers = new AxiosHeaders()
  return new AxiosError(
    `HTTP ${status}`,
    AxiosError.ERR_BAD_REQUEST,
    undefined,
    undefined,
    {
      status,
      statusText: String(status),
      headers,
      config: { headers },
      data: detail ? { detail } : {},
    },
  )
}

function mockHealthyAdminResponses() {
  mockedGet.mockImplementation(async (url, config) => {
    const params = (config?.params ?? {}) as Record<string, unknown>

    if (url === '/api/admin/company-requests' && params.status === 'pending') {
      return {
        data: {
          items: [
            {
              id: 'req-1',
              company_name: 'Orion Health',
              owner_name: 'Elena Vance',
              email: 'elena@orion.health',
              phone: '+1-555-0142',
              status: 'pending',
              rejection_reason: null,
              reviewed_by: null,
              reviewed_at: null,
              organization_id: null,
              created_at: '2026-12-22T09:00:00Z',
              updated_at: '2026-12-22T09:00:00Z',
              documents: [
                {
                  id: 'doc-1',
                  original_name: 'registration.pdf',
                  size_bytes: 51200,
                  created_at: '2026-12-22T09:00:00Z',
                },
              ],
            },
          ],
          total: 4,
          page: 1,
          page_size: 5,
        },
      }
    }
    if (url === '/api/admin/company-requests' && params.status === 'approved') {
      return { data: { items: [], total: 2, page: 1, page_size: 1 } }
    }
    if (url === '/api/admin/company-requests' && params.status === 'rejected') {
      return { data: { items: [], total: 3, page: 1, page_size: 1 } }
    }
    if (url === '/api/admin/organizations' && params.is_active === true) {
      return { data: { items: [], total: 5, page: 1, page_size: 1 } }
    }
    if (url === '/api/admin/organizations') {
      return {
        data: {
          items: [
            {
              id: 'org-1',
              name: 'Atlas Labs',
              code: 'atlas-labs',
              description: null,
              is_active: true,
              created_by: null,
              created_at: '2026-12-19T08:00:00Z',
              updated_at: '2026-12-19T08:00:00Z',
            },
          ],
          total: 6,
          page: 1,
          page_size: 5,
        },
      }
    }
    throw new Error(`Unexpected GET ${url}`)
  })
}

function renderAdminDashboard(onLogout = vi.fn(), onSessionExpired = vi.fn()) {
  return render(
    <MemoryRouter initialEntries={['/platform/admin']}>
      <Routes>
        <Route
          path="/platform/admin"
          element={(
            <AdminDashboardPage
              accessToken="admin-token-123"
              user={adminUser}
              onLogout={onLogout}
              onSessionExpired={onSessionExpired}
            />
          )}
        />
      </Routes>
    </MemoryRouter>,
  )
}

describe('AdminDashboardPage (Module 8)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('loads real company-request and organization stats without calling SuperAdmin endpoints', async () => {
    const user = userEvent.setup()
    mockHealthyAdminResponses()

    renderAdminDashboard()

    expect(document.title).toBe('Admin Dashboard · KnowBase AI')
    expect(screen.getByText('Loading platform overview…')).toBeInTheDocument()

    expect(await screen.findByText('Orion Health')).toBeInTheDocument()
    expect(screen.getByText('Elena Vance')).toBeInTheDocument()
    expect(screen.getByText('1 PDF')).toBeInTheDocument()
    expect(screen.getByText('Atlas Labs')).toBeInTheDocument()
    expect(screen.getByText('atlas-labs')).toBeInTheDocument()

    expect(screen.getByText('6')).toBeInTheDocument()
    expect(screen.getByText(/5 active organizations/i)).toBeInTheDocument()
    expect(screen.getByText('4')).toBeInTheDocument()
    expect(screen.getByText('2')).toBeInTheDocument()
    expect(screen.getByText('3')).toBeInTheDocument()

    const calledUrls = mockedGet.mock.calls.map(([url]) => url)
    expect(calledUrls.some((url) => url.startsWith('/api/superadmin'))).toBe(false)

    expect(mockedGet).toHaveBeenCalledWith(
      '/api/admin/company-requests',
      expect.objectContaining({
        headers: { Authorization: 'Bearer admin-token-123' },
        params: { status: 'rejected', page: 1, page_size: 1 },
      }),
    )

    const initialCalls = mockedGet.mock.calls.length
    await user.click(screen.getByRole('button', { name: /refresh/i }))
    await waitFor(() => {
      expect(mockedGet.mock.calls.length).toBeGreaterThan(initialCalls)
    })
  })

  it('renders empty states when there are no pending requests or organizations', async () => {
    mockedGet.mockResolvedValue({ data: { items: [], total: 0, page: 1, page_size: 1 } })

    renderAdminDashboard()

    expect(await screen.findByText('No pending registration requests')).toBeInTheDocument()
    expect(screen.getByText('No organizations provisioned')).toBeInTheDocument()
  })

  it('handles full network failure with retry and partial failure gracefully', async () => {
    const user = userEvent.setup()
    mockedGet.mockRejectedValue(new AxiosError('Network Error'))

    renderAdminDashboard()

    expect(await screen.findByRole('alert')).toHaveTextContent(/Unable to reach KnowBase AI/i)

    mockHealthyAdminResponses()
    await user.click(screen.getByRole('button', { name: /try again/i }))
    expect(await screen.findByText('Orion Health')).toBeInTheDocument()

    mockedGet.mockImplementation(async (url, config) => {
      const params = (config?.params ?? {}) as Record<string, unknown>
      if (url === '/api/admin/company-requests' && params.status === 'rejected') {
        throw makeAxiosError(500, 'Database error')
      }
      if (url === '/api/admin/company-requests' && params.status === 'pending') {
        return { data: { items: [], total: 0, page: 1, page_size: 5 } }
      }
      if (url === '/api/admin/organizations' && params.is_active === undefined) {
        return { data: { items: [], total: 2, page: 1, page_size: 5 } }
      }
      return { data: { items: [], total: 1, page: 1, page_size: 1 } }
    })

    await user.click(screen.getByRole('button', { name: /refresh/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Some platform statistics could not be loaded/i,
    )
    expect(screen.getByText('—')).toBeInTheDocument()
  })

  it('triggers onSessionExpired on 401 and displays permission notice on 403', async () => {
    const onSessionExpired = vi.fn()
    mockedGet.mockRejectedValue(makeAxiosError(401, 'Invalid credentials'))

    renderAdminDashboard(vi.fn(), onSessionExpired)
    await waitFor(() => expect(onSessionExpired).toHaveBeenCalledTimes(1))

    mockedGet.mockRejectedValue(makeAxiosError(403, 'Forbidden'))
    renderAdminDashboard()
    expect(await screen.findByRole('alert')).toHaveTextContent(/Admin access is required/i)
    expect(screen.queryByRole('button', { name: /try again/i })).not.toBeInTheDocument()
  })

  it('hides SuperAdmin nav items for Admin and supports mobile drawer and logout', async () => {
    const user = userEvent.setup()
    const onLogout = vi.fn()
    mockHealthyAdminResponses()

    renderAdminDashboard(onLogout)
    expect(await screen.findByText('Orion Health')).toBeInTheDocument()

    expect(screen.queryByText('Admin Management')).not.toBeInTheDocument()
    const dashboardLinks = screen.getAllByRole('link', { name: 'Dashboard' })
    expect(dashboardLinks[0]).toHaveAttribute('aria-current', 'page')
    expect(screen.getAllByText('Registration Requests').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Organizations').length).toBeGreaterThan(0)

    const menuTrigger = screen.getByRole('button', { name: 'Open navigation menu' })
    await user.click(menuTrigger)
    expect(menuTrigger).toHaveAttribute('aria-expanded', 'true')

    await user.click(screen.getByRole('button', { name: 'Close navigation menu' }))
    expect(menuTrigger).toHaveAttribute('aria-expanded', 'false')

    await user.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(onLogout).toHaveBeenCalledTimes(1)
  })
})
