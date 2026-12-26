import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AxiosError, AxiosHeaders } from 'axios'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from '../../api/axios.js'
import type { LoginUser } from '../../api/auth.js'
import type { CompanyRequestItem } from '../../features/company-requests/api.js'
import RegistrationRequestsPage from './RegistrationRequestsPage.js'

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

const adminUser: LoginUser = {
  id: 'adm-1',
  username: 'platform_admin',
  email: 'admin@knowbase.ai',
  full_name: 'Sam Admin',
  role: 'Admin',
  organization_id: null,
  department_id: null,
}

const sampleRequests: CompanyRequestItem[] = [
  {
    id: 'req-1',
    company_name: 'Northstar Labs',
    owner_name: 'Elena Vance',
    email: 'elena@northstar.io',
    phone: '+1 555-0101',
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
        original_name: 'articles.pdf',
        size_bytes: 2048,
        created_at: '2026-12-22T09:00:00Z',
      },
      {
        id: 'doc-2',
        original_name: 'tax.pdf',
        size_bytes: 4096,
        created_at: '2026-12-22T09:00:00Z',
      },
    ],
  },
  {
    id: 'req-2',
    company_name: 'Helios Bio',
    owner_name: 'Omar Patel',
    email: 'omar@helios.bio',
    phone: null,
    status: 'approved',
    rejection_reason: null,
    reviewed_by: 'adm-1',
    reviewed_at: '2026-12-23T12:00:00Z',
    organization_id: null,
    created_at: '2026-12-20T09:00:00Z',
    updated_at: '2026-12-23T12:00:00Z',
    documents: [
      {
        id: 'doc-3',
        original_name: 'registration.pdf',
        size_bytes: 1024,
        created_at: '2026-12-20T09:00:00Z',
      },
    ],
  },
  {
    id: 'req-3',
    company_name: 'Cedar Analytics',
    owner_name: 'Mina Kim',
    email: 'mina@cedar.co',
    phone: '555-0192',
    status: 'activated',
    rejection_reason: null,
    reviewed_by: 'sa-1',
    reviewed_at: '2026-12-21T15:00:00Z',
    organization_id: 'org-3',
    created_at: '2026-12-18T09:00:00Z',
    updated_at: '2026-12-21T15:00:00Z',
    documents: [
      {
        id: 'doc-4',
        original_name: 'charter.pdf',
        size_bytes: 1024,
        created_at: '2026-12-18T09:00:00Z',
      },
    ],
  },
  {
    id: 'req-4',
    company_name: 'Quarry Inc',
    owner_name: 'Jon Reyes',
    email: 'jon@quarry.example',
    phone: '555-0133',
    status: 'rejected',
    rejection_reason: 'Unreadable document',
    reviewed_by: 'adm-1',
    reviewed_at: '2026-12-19T14:00:00Z',
    organization_id: null,
    created_at: '2026-12-17T09:00:00Z',
    updated_at: '2026-12-19T14:00:00Z',
    documents: [],
  },
]

function makeAxiosError(status: number, detail?: string): AxiosError {
  const headers = new AxiosHeaders()
  return new AxiosError(
    `Request failed with status ${status}`,
    AxiosError.ERR_BAD_REQUEST,
    undefined,
    undefined,
    {
      status,
      statusText: String(status),
      headers,
      config: { headers },
      data: detail !== undefined ? { detail } : {},
    },
  )
}

function renderPage(user: LoginUser = superAdminUser, onSessionExpired = vi.fn(), onLogout = vi.fn()) {
  return {
    onSessionExpired,
    onLogout,
    ...render(
      <MemoryRouter initialEntries={['/platform/requests']}>
        <Routes>
          <Route
            path="/platform/requests"
            element={(
              <RegistrationRequestsPage
                accessToken="tok-123"
                user={user}
                onLogout={onLogout}
                onSessionExpired={onSessionExpired}
              />
            )}
          />
        </Routes>
      </MemoryRouter>,
    ),
  }
}

describe('RegistrationRequestsPage (Module 11)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows loading state, renders all returned request fields and statuses, and supports pagination', async () => {
    const user = userEvent.setup()
    let resolveInitial!: (value: { data: unknown }) => void
    mockedGet
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveInitial = resolve
        }) as never,
      )
      .mockResolvedValueOnce({
        data: {
          items: [sampleRequests[3]],
          total: 25,
          page: 2,
          page_size: 20,
        },
      })

    renderPage(superAdminUser)

    expect(document.title).toBe('Registration Requests · KnowBase AI')
    expect(screen.getByText('Loading registration requests…')).toBeInTheDocument()

    resolveInitial({
      data: {
        items: sampleRequests,
        total: 25,
        page: 1,
        page_size: 20,
      },
    })

    expect(await screen.findByText('Northstar Labs')).toBeInTheDocument()
    expect(screen.getByText('elena@northstar.io')).toBeInTheDocument()
    expect(screen.getByText('articles.pdf, tax.pdf')).toBeInTheDocument()
    expect(screen.getByText('25 total')).toBeInTheDocument()
    expect(screen.getByText('Showing 1–20 of 25 requests')).toBeInTheDocument()

    expect(screen.getAllByText('Pending').length).toBeGreaterThanOrEqual(2)
    expect(screen.getAllByText('Approved').length).toBeGreaterThanOrEqual(2)
    expect(screen.getAllByText('Activated').length).toBeGreaterThanOrEqual(2)
    expect(screen.getAllByText('Rejected').length).toBeGreaterThanOrEqual(2)

    expect(mockedGet).toHaveBeenNthCalledWith(
      1,
      '/api/admin/company-requests',
      expect.objectContaining({
        headers: { Authorization: 'Bearer tok-123' },
        params: {
          status: undefined,
          search: undefined,
          page: 1,
          page_size: 20,
        },
      }),
    )

    const reviewLinks = screen.getAllByRole('link', { name: 'Review' })
    expect(reviewLinks[0]).toHaveAttribute('href', '/platform/requests/req-1')

    await user.click(screen.getByRole('button', { name: 'Next' }))

    await waitFor(() => {
      expect(mockedGet).toHaveBeenNthCalledWith(
        2,
        '/api/admin/company-requests',
        expect.objectContaining({
          params: {
            status: undefined,
            search: undefined,
            page: 2,
            page_size: 20,
          },
        }),
      )
    })
    expect(await screen.findByText('Showing 21–25 of 25 requests')).toBeInTheDocument()
  })

  it('supports search, status filtering, and clearing active filters', async () => {
    const user = userEvent.setup()
    mockedGet
      .mockResolvedValueOnce({
        data: { items: sampleRequests, total: 4, page: 1, page_size: 20 },
      })
      .mockResolvedValueOnce({
        data: { items: [sampleRequests[0]], total: 1, page: 1, page_size: 20 },
      })
      .mockResolvedValueOnce({
        data: { items: [], total: 0, page: 1, page_size: 20 },
      })
      .mockResolvedValueOnce({
        data: { items: sampleRequests, total: 4, page: 1, page_size: 20 },
      })

    renderPage(adminUser)

    expect(await screen.findByText('Northstar Labs')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Admin Management' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Registration Requests' })).toHaveAttribute(
      'aria-current',
      'page',
    )

    await user.selectOptions(screen.getByLabelText('Status'), 'pending')

    await waitFor(() => {
      expect(mockedGet).toHaveBeenNthCalledWith(
        2,
        '/api/admin/company-requests',
        expect.objectContaining({
          params: {
            status: 'pending',
            search: undefined,
            page: 1,
            page_size: 20,
          },
        }),
      )
    })

    await user.type(screen.getByLabelText('Search'), '  nonexistent  ')
    await user.click(screen.getByRole('button', { name: 'Search' }))

    await waitFor(() => {
      expect(mockedGet).toHaveBeenNthCalledWith(
        3,
        '/api/admin/company-requests',
        expect.objectContaining({
          params: {
            status: 'pending',
            search: 'nonexistent',
            page: 1,
            page_size: 20,
          },
        }),
      )
    })

    expect(await screen.findByText('No matching registration requests')).toBeInTheDocument()
    const clearButtons = screen.getAllByRole('button', { name: 'Clear filters' })
    await user.click(clearButtons[clearButtons.length - 1])

    await waitFor(() => {
      expect(mockedGet).toHaveBeenNthCalledWith(
        4,
        '/api/admin/company-requests',
        expect.objectContaining({
          params: {
            status: undefined,
            search: undefined,
            page: 1,
            page_size: 20,
          },
        }),
      )
    })
    expect(await screen.findByText('Quarry Inc')).toBeInTheDocument()
  })

  it('renders an empty queue message when no registration requests exist', async () => {
    mockedGet.mockResolvedValueOnce({
      data: { items: [], total: 0, page: 1, page_size: 20 },
    })

    renderPage(superAdminUser)

    expect(await screen.findByText('No registration requests yet')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument()
  })

  it('handles load failure with retry and notifies parent on 401 or displays 403 error', async () => {
    const user = userEvent.setup()
    const onSessionExpired = vi.fn()
    mockedGet
      .mockRejectedValueOnce(new AxiosError('Network Error'))
      .mockResolvedValueOnce({
        data: { items: [sampleRequests[0]], total: 1, page: 1, page_size: 20 },
      })
      .mockRejectedValueOnce(makeAxiosError(403, 'Platform admin required'))
      .mockRejectedValueOnce(makeAxiosError(401))

    renderPage(adminUser, onSessionExpired)

    expect(
      await screen.findByText('Unable to reach KnowBase AI. Check your connection and try again.'),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Northstar Labs')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(await screen.findByText('Platform admin required')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => {
      expect(onSessionExpired).toHaveBeenCalledTimes(1)
    })
  })
})
