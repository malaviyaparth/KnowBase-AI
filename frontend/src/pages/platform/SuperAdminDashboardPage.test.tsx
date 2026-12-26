import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AxiosError, AxiosHeaders } from 'axios'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from '../../api/axios.js'
import type { LoginUser } from '../../api/auth.js'
import SuperAdminDashboardPage from './SuperAdminDashboardPage.js'

vi.mock('../../api/axios.js', () => ({
  default: {
    get: vi.fn(),
  },
}))

const mockedGet = vi.mocked(api.get)

const superAdminUser: LoginUser = {
  id: 'sa-1',
  username: 'superadmin',
  email: 'superadmin@knowbase.ai',
  full_name: 'Ada SuperAdmin',
  role: 'SuperAdmin',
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

function mockHealthyDashboardResponses() {
  mockedGet.mockImplementation(async (url, config) => {
    const params = (config?.params ?? {}) as Record<string, unknown>

    if (url === '/api/superadmin/admins/' && params.is_active === true) {
      return { data: { items: [], total: 4, page: 1, page_size: 1 } }
    }
    if (url === '/api/superadmin/admins/') {
      return { data: { items: [], total: 6, page: 1, page_size: 1 } }
    }
    if (url === '/api/superadmin/admins/invitations') {
      return { data: { items: [], total: 2, page: 1, page_size: 1 } }
    }
    if (url === '/api/admin/company-requests' && params.status === 'pending') {
      return {
        data: {
          items: [
            {
              id: 'req-1',
              company_name: 'Nova AI',
              owner_name: 'Grace Hopper',
              email: 'grace@nova.ai',
              phone: '+1-555-0100',
              status: 'pending',
              rejection_reason: null,
              reviewed_by: null,
              reviewed_at: null,
              organization_id: null,
              created_at: '2026-12-20T10:00:00Z',
              updated_at: '2026-12-20T10:00:00Z',
              documents: [
                {
                  id: 'doc-1',
                  original_name: 'incorporation.pdf',
                  size_bytes: 102400,
                  created_at: '2026-12-20T10:00:00Z',
                },
                {
                  id: 'doc-2',
                  original_name: 'tax.pdf',
                  size_bytes: 204800,
                  created_at: '2026-12-20T10:00:00Z',
                },
              ],
            },
          ],
          total: 3,
          page: 1,
          page_size: 5,
        },
      }
    }
    if (url === '/api/admin/company-requests' && params.status === 'approved') {
      return { data: { items: [], total: 1, page: 1, page_size: 1 } }
    }
    if (url === '/api/admin/organizations' && params.is_active === true) {
      return { data: { items: [], total: 7, page: 1, page_size: 1 } }
    }
    if (url === '/api/admin/organizations') {
      return {
        data: {
          items: [
            {
              id: 'org-1',
              name: 'Acme Corp',
              code: 'acme-corp',
              description: null,
              is_active: true,
              created_by: null,
              created_at: '2026-12-18T08:00:00Z',
              updated_at: '2026-12-18T08:00:00Z',
            },
            {
              id: 'org-2',
              name: 'Dormant LLC',
              code: 'dormant-llc',
              description: null,
              is_active: false,
              created_by: null,
              created_at: '2026-12-15T08:00:00Z',
              updated_at: '2026-12-16T08:00:00Z',
            },
          ],
          total: 9,
          page: 1,
          page_size: 5,
        },
      }
    }
    throw new Error(`Unexpected GET ${url}`)
  })
}

function renderDashboard(onLogout = vi.fn(), onSessionExpired = vi.fn()) {
  return render(
    <MemoryRouter initialEntries={['/platform/superadmin']}>
      <Routes>
        <Route
          path="/platform/superadmin"
          element={(
            <SuperAdminDashboardPage
              accessToken="sa-token-xyz"
              user={superAdminUser}
              onLogout={onLogout}
              onSessionExpired={onSessionExpired}
            />
          )}
        />
      </Routes>
    </MemoryRouter>,
  )
}

describe('SuperAdminDashboardPage (Module 7)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows loading state, fetches real counts and recent items, and supports refresh', async () => {
    const user = userEvent.setup()
    mockHealthyDashboardResponses()

    renderDashboard()

    expect(document.title).toBe('SuperAdmin Dashboard · KnowBase AI')
    expect(screen.getByText('Loading platform overview…')).toBeInTheDocument()

    expect(await screen.findByText('Nova AI')).toBeInTheDocument()
    expect(screen.getByText('Grace Hopper')).toBeInTheDocument()
    expect(screen.getByText('2 PDFs')).toBeInTheDocument()
    expect(screen.getByText('Acme Corp')).toBeInTheDocument()
    expect(screen.getByText('acme-corp')).toBeInTheDocument()
    expect(screen.getByText('Dormant LLC')).toBeInTheDocument()
    expect(screen.getByText('Active')).toBeInTheDocument()
    expect(screen.getByText('Inactive')).toBeInTheDocument()

    expect(screen.getByText('9')).toBeInTheDocument()
    expect(screen.getByText(/7 active organizations/i)).toBeInTheDocument()
    expect(screen.getByText('3')).toBeInTheDocument()
    expect(screen.getByText('1')).toBeInTheDocument()
    expect(screen.getByText('6')).toBeInTheDocument()
    expect(screen.getByText(/4 active · 2 pending invites/i)).toBeInTheDocument()

    expect(mockedGet).toHaveBeenCalledWith(
      '/api/superadmin/admins/',
      expect.objectContaining({
        headers: { Authorization: 'Bearer sa-token-xyz' },
        params: { page: 1, page_size: 1 },
      }),
    )
    expect(mockedGet).toHaveBeenCalledWith(
      '/api/admin/company-requests',
      expect.objectContaining({
        params: { status: 'pending', page: 1, page_size: 5 },
      }),
    )

    const initialCallCount = mockedGet.mock.calls.length
    await user.click(screen.getByRole('button', { name: /refresh/i }))
    await waitFor(() => {
      expect(mockedGet.mock.calls.length).toBeGreaterThan(initialCallCount)
    })
  })

  it('renders empty states when there are no pending requests or organizations', async () => {
    mockedGet.mockResolvedValue({ data: { items: [], total: 0, page: 1, page_size: 1 } })

    renderDashboard()

    expect(await screen.findByText('No pending registration requests')).toBeInTheDocument()
    expect(screen.getByText('No organizations provisioned')).toBeInTheDocument()
  })

  it('handles full API failure with retry and partial failures gracefully', async () => {
    const user = userEvent.setup()
    mockedGet.mockRejectedValue(new AxiosError('Network Error'))

    renderDashboard()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Unable to reach KnowBase AI/i,
    )

    mockHealthyDashboardResponses()
    await user.click(screen.getByRole('button', { name: /try again/i }))
    expect(await screen.findByText('Nova AI')).toBeInTheDocument()

    // Now simulate a partial failure where invitations fails with 500
    mockedGet.mockImplementation(async (url, config) => {
      if (url === '/api/superadmin/admins/invitations') {
        throw makeAxiosError(500, 'Internal error')
      }
      const params = (config?.params ?? {}) as Record<string, unknown>
      if (url === '/api/admin/company-requests' && params.status === 'pending') {
        return { data: { items: [], total: 0, page: 1, page_size: 5 } }
      }
      if (url === '/api/admin/organizations' && params.is_active === undefined) {
        return { data: { items: [], total: 2, page: 1, page_size: 5 } }
      }
      return { data: { items: [], total: 2, page: 1, page_size: 1 } }
    })

    await user.click(screen.getByRole('button', { name: /refresh/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Some platform statistics could not be loaded/i,
    )
    expect(screen.getByText(/2 active · — pending invites/i)).toBeInTheDocument()
  })

  it('triggers onSessionExpired on 401 and shows permission error on 403', async () => {
    const onSessionExpired = vi.fn()
    mockedGet.mockRejectedValue(makeAxiosError(401, 'Invalid credentials'))

    renderDashboard(vi.fn(), onSessionExpired)
    await waitFor(() => expect(onSessionExpired).toHaveBeenCalledTimes(1))

    mockedGet.mockRejectedValue(makeAxiosError(403, 'Forbidden'))
    renderDashboard()
    expect(await screen.findByRole('alert')).toHaveTextContent(/SuperAdmin access is required/i)
    expect(screen.queryByRole('button', { name: /try again/i })).not.toBeInTheDocument()
  })

  it('exposes accessible sidebar navigation, mobile drawer controls, and logout action', async () => {
    const user = userEvent.setup()
    const onLogout = vi.fn()
    mockHealthyDashboardResponses()

    renderDashboard(onLogout)
    expect(await screen.findByText('Nova AI')).toBeInTheDocument()

    const dashboardLinks = screen.getAllByRole('link', { name: 'Dashboard' })
    expect(dashboardLinks[0]).toHaveAttribute('aria-current', 'page')

    const menuTrigger = screen.getByRole('button', { name: 'Open navigation menu' })
    expect(menuTrigger).toHaveAttribute('aria-expanded', 'false')

    await user.click(menuTrigger)
    expect(menuTrigger).toHaveAttribute('aria-expanded', 'true')

    const closeBtn = screen.getByRole('button', { name: 'Close navigation menu' })
    await user.click(closeBtn)
    expect(menuTrigger).toHaveAttribute('aria-expanded', 'false')

    await user.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(onLogout).toHaveBeenCalledTimes(1)
  })
})
