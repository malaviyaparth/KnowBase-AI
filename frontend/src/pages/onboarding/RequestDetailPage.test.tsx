import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AxiosError, AxiosHeaders } from 'axios'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from '../../api/axios.js'
import type { LoginUser } from '../../api/auth.js'
import type { CompanyRequestItem } from '../../features/company-requests/api.js'
import RequestDetailPage from './RequestDetailPage.js'

vi.mock('../../api/axios.js', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
  },
}))

const mockedGet = vi.mocked(api.get)
const mockedPost = vi.mocked(api.post)

const adminUser: LoginUser = {
  id: 'adm-1',
  username: 'platform_admin',
  email: 'admin@knowbase.ai',
  full_name: 'Sam Admin',
  role: 'Admin',
  organization_id: null,
  department_id: null,
}

const superAdminUser: LoginUser = {
  id: 'sa-1',
  username: 'superadmin',
  email: 'superadmin@knowbase.ai',
  full_name: 'Ada SuperAdmin',
  role: 'SuperAdmin',
  organization_id: null,
  department_id: null,
}

const pendingRequest: CompanyRequestItem = {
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
  ],
}

const approvedRequest: CompanyRequestItem = {
  ...pendingRequest,
  status: 'approved',
  reviewed_by: 'adm-1',
  reviewed_at: '2026-12-23T12:00:00Z',
  updated_at: '2026-12-23T12:00:00Z',
}

const rejectedRequest: CompanyRequestItem = {
  ...pendingRequest,
  status: 'rejected',
  rejection_reason: 'Certificate expired in 2024',
  reviewed_by: 'adm-1',
  reviewed_at: '2026-12-23T12:00:00Z',
  updated_at: '2026-12-23T12:00:00Z',
}

const activatedRequest: CompanyRequestItem = {
  ...approvedRequest,
  status: 'activated',
  organization_id: 'org-42',
  updated_at: '2026-12-24T12:00:00Z',
}

function makeAxiosError(status: number, data?: unknown): AxiosError {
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
      data: data ?? {},
    },
  )
}

function renderDetailPage(
  requestId = 'req-1',
  user: LoginUser = adminUser,
  onSessionExpired = vi.fn(),
) {
  return {
    onSessionExpired,
    ...render(
      <MemoryRouter initialEntries={[`/platform/requests/${requestId}`]}>
        <Routes>
          <Route
            path="/platform/requests/:requestId"
            element={(
              <RequestDetailPage
                accessToken="tok-123"
                user={user}
                onLogout={vi.fn()}
                onSessionExpired={onSessionExpired}
              />
            )}
          />
          <Route path="/platform/requests" element={<div>Requests Queue Route</div>} />
        </Routes>
      </MemoryRouter>,
    ),
  }
}

describe('RequestDetailPage (Module 12)', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('loads request details, highlights Registration Requests nav, and downloads PDF documents with Blob error handling', async () => {
    const user = userEvent.setup()
    let resolveDetail!: (value: { data: CompanyRequestItem }) => void
    mockedGet
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveDetail = resolve
        }) as never,
      )
      .mockResolvedValueOnce({ data: new Blob(['%PDF-1.4'], { type: 'application/pdf' }) })
      .mockRejectedValueOnce(
        makeAxiosError(
          404,
          new Blob([JSON.stringify({ detail: 'Registration document file not found' })], {
            type: 'application/json',
          }),
        ),
      )

    const createObjectUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-pdf')
    const revokeObjectUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {})

    renderDetailPage('req-1', superAdminUser)

    expect(screen.getByText('Loading registration request details…')).toBeInTheDocument()

    resolveDetail({ data: pendingRequest })

    expect(await screen.findByRole('heading', { name: 'Northstar Labs' })).toBeInTheDocument()
    await waitFor(() => {
      expect(document.title).toBe('Northstar Labs · Request Review · KnowBase AI')
    })
    expect(screen.getByRole('link', { name: 'Registration Requests' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(screen.getByText('Elena Vance')).toBeInTheDocument()
    expect(screen.getAllByText('elena@northstar.io').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('articles.pdf')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Download articles.pdf' }))

    await waitFor(() => {
      expect(mockedGet).toHaveBeenNthCalledWith(
        2,
        '/api/admin/company-requests/req-1/documents/doc-1',
        expect.objectContaining({
          headers: { Authorization: 'Bearer tok-123' },
          responseType: 'blob',
        }),
      )
    })
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1)
    expect(anchorClickSpy).toHaveBeenCalledTimes(1)
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:mock-pdf')

    await user.click(screen.getByRole('button', { name: 'Download articles.pdf' }))
    expect(await screen.findByText('Registration document file not found')).toBeInTheDocument()

    createObjectUrlSpy.mockRestore()
    revokeObjectUrlSpy.mockRestore()
    anchorClickSpy.mockRestore()
  })

  it('requires confirmation before approving a pending request and handles 409 conflicts', async () => {
    const user = userEvent.setup()
    mockedGet.mockResolvedValueOnce({ data: pendingRequest })
    mockedPost
      .mockRejectedValueOnce(makeAxiosError(409, { detail: 'A company with this name is already registered' }))
      .mockResolvedValueOnce({ data: approvedRequest })

    renderDetailPage('req-1', adminUser)

    expect(await screen.findByRole('heading', { name: 'Northstar Labs' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Approve request' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('Approve registration request?')).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Approve request' }))
    expect(
      await within(dialog).findByText('A company with this name is already registered'),
    ).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Approve request' }))

    await waitFor(() => {
      expect(mockedPost).toHaveBeenNthCalledWith(
        2,
        '/api/admin/company-requests/req-1/approve',
        {},
        { headers: { Authorization: 'Bearer tok-123' } },
      )
    })

    expect(
      await screen.findByText(/Approved Northstar Labs\. A one-time owner activation link has been queued/i),
    ).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Resend activation email' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Approve request' })).not.toBeInTheDocument()
  })

  it('validates rejection reason, submits rejection, and hides document downloads afterward', async () => {
    const user = userEvent.setup()
    mockedGet.mockResolvedValueOnce({ data: pendingRequest })
    mockedPost.mockResolvedValueOnce({ data: rejectedRequest })

    renderDetailPage('req-1', adminUser)

    expect(await screen.findByRole('heading', { name: 'Northstar Labs' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Reject request' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('Reject registration request')).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Confirm rejection' }))
    expect(within(dialog).getByText('Enter a reason for rejecting this request.')).toBeInTheDocument()
    expect(mockedPost).not.toHaveBeenCalled()

    await user.type(
      within(dialog).getByLabelText('Rejection reason'),
      '  Certificate expired in 2024  ',
    )
    await user.click(within(dialog).getByRole('button', { name: 'Confirm rejection' }))

    await waitFor(() => {
      expect(mockedPost).toHaveBeenCalledWith(
        '/api/admin/company-requests/req-1/reject',
        { reason: 'Certificate expired in 2024' },
        { headers: { Authorization: 'Bearer tok-123' } },
      )
    })

    expect(
      await screen.findByText(/Rejected registration request for Northstar Labs/i),
    ).toBeInTheDocument()
    expect(screen.getByText('Certificate expired in 2024')).toBeInTheDocument()
    expect(screen.getByText('Removed on rejection')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Download articles.pdf' })).not.toBeInTheDocument()
  })

  it('allows resending activation email on approved requests and shows read-only activated workspace state', async () => {
    const user = userEvent.setup()
    mockedGet
      .mockResolvedValueOnce({ data: approvedRequest })
      .mockResolvedValueOnce({ data: activatedRequest })
    mockedPost.mockResolvedValueOnce({ data: approvedRequest })

    renderDetailPage('req-1', adminUser)

    expect(await screen.findByRole('button', { name: 'Resend activation email' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Resend activation email' }))

    const dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Send activation email' }))

    await waitFor(() => {
      expect(mockedPost).toHaveBeenCalledWith(
        '/api/admin/company-requests/req-1/resend-activation',
        {},
        { headers: { Authorization: 'Bearer tok-123' } },
      )
    })

    expect(
      await screen.findByText(/Sent a new owner activation email to elena@northstar\.io/i),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(await screen.findByText('org-42')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Resend activation email' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Approve request' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reject request' })).not.toBeInTheDocument()
  })

  it('handles 404 not found, 403 permission error with retry, and 401 session expiration', async () => {
    const user = userEvent.setup()
    const onSessionExpired = vi.fn()
    mockedGet.mockRejectedValueOnce(
      makeAxiosError(404, { detail: 'Company registration request not found' }),
    )

    const notFoundView = renderDetailPage('missing-id', adminUser, onSessionExpired)

    expect(await screen.findByText('Registration request not found')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Return to registration requests' })).toHaveAttribute(
      'href',
      '/platform/requests',
    )
    notFoundView.unmount()

    mockedGet
      .mockRejectedValueOnce(makeAxiosError(403, { detail: 'Platform admin required' }))
      .mockRejectedValueOnce(makeAxiosError(401))

    renderDetailPage('req-2', adminUser, onSessionExpired)
    expect(await screen.findByText('Platform admin required')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => {
      expect(onSessionExpired).toHaveBeenCalledTimes(1)
    })
  })
})
