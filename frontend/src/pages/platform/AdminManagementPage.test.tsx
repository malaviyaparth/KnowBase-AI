import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AxiosError, AxiosHeaders } from 'axios'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from '../../api/axios.js'
import type { LoginUser } from '../../api/auth.js'
import type { AdminInvitationItem, AdminListItem } from '../../features/admins/api.js'
import AdminManagementPage from './AdminManagementPage.js'

vi.mock('../../api/axios.js', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}))

const mockedGet = vi.mocked(api.get)
const mockedPost = vi.mocked(api.post)
const mockedPatch = vi.mocked(api.patch)
const mockedDelete = vi.mocked(api.delete)

const superAdminUser: LoginUser = {
  id: 'sa-1',
  username: 'superadmin',
  email: 'superadmin@knowbase.ai',
  full_name: 'Ada SuperAdmin',
  role: 'SuperAdmin',
  organization_id: null,
  department_id: null,
}

const sampleAdmin1: AdminListItem = {
  id: 'admin-1',
  username: 'alice_admin',
  email: 'alice@knowbase.ai',
  full_name: 'Alice Admin',
  role: 'Admin',
  organization_id: null,
  department_id: null,
  is_active: true,
  deleted_at: null,
  created_at: '2026-12-10T10:00:00Z',
  updated_at: '2026-12-12T10:00:00Z',
  last_login_at: '2026-12-20T09:00:00Z',
}

const sampleAdmin2: AdminListItem = {
  id: 'admin-2',
  username: 'bob_admin',
  email: 'bob@knowbase.ai',
  full_name: 'Bob Admin',
  role: 'Admin',
  organization_id: null,
  department_id: null,
  is_active: false,
  deleted_at: '2026-12-21T08:00:00Z',
  created_at: '2026-12-08T10:00:00Z',
  updated_at: '2026-12-21T08:00:00Z',
  last_login_at: null,
}

const pendingInvite: AdminInvitationItem = {
  id: 'inv-1',
  email: 'pending.admin@knowbase.ai',
  purpose: 'admin_invite',
  status: 'pending',
  role_id: 2,
  invited_by: 'sa-1',
  expires_at: '2026-12-29T10:00:00Z',
  used_at: null,
  revoked_at: null,
  created_at: '2026-12-26T10:00:00Z',
}

const usedInvite: AdminInvitationItem = {
  id: 'inv-2',
  email: 'alice@knowbase.ai',
  purpose: 'admin_invite',
  status: 'used',
  role_id: 2,
  invited_by: 'sa-1',
  expires_at: '2026-12-15T10:00:00Z',
  used_at: '2026-12-10T10:00:00Z',
  revoked_at: null,
  created_at: '2026-12-09T10:00:00Z',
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

function mockDefaultLists() {
  mockedGet.mockImplementation(async (url, config) => {
    const params = (config?.params ?? {}) as Record<string, unknown>

    if (url === '/api/superadmin/admins/') {
      const items = params.include_deleted ? [sampleAdmin1, sampleAdmin2] : [sampleAdmin1]
      return {
        data: {
          items,
          total: items.length,
          page: Number(params.page ?? 1),
          page_size: 20,
        },
      }
    }

    if (url === `/api/superadmin/admins/${sampleAdmin1.id}`) {
      return { data: sampleAdmin1 }
    }

    if (url === '/api/superadmin/admins/invitations') {
      const allInvites = [pendingInvite, usedInvite]
      const filtered = params.status
        ? allInvites.filter((inv) => inv.status === params.status)
        : allInvites
      return {
        data: {
          items: filtered,
          total: filtered.length,
          page: Number(params.page ?? 1),
          page_size: 20,
        },
      }
    }

    throw new Error(`Unexpected GET ${url}`)
  })
}

function renderPage(onLogout = vi.fn(), onSessionExpired = vi.fn()) {
  return render(
    <MemoryRouter initialEntries={['/platform/admins']}>
      <Routes>
        <Route
          path="/platform/admins"
          element={(
            <AdminManagementPage
              accessToken="sa-tok-1"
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

describe('AdminManagementPage (Module 9)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('lists admins, supports search/status/include-deleted filters, and views admin details', async () => {
    const user = userEvent.setup()
    mockDefaultLists()

    renderPage()

    expect(document.title).toBe('Admin Management · KnowBase AI')
    expect(await screen.findByText('Alice Admin')).toBeInTheDocument()
    expect(screen.getByText('@alice_admin')).toBeInTheDocument()
    expect(screen.getByText('Showing 1–1 of 1 admins')).toBeInTheDocument()

    // Filter search & status
    await user.type(screen.getByLabelText('Search admins'), 'alice')
    await user.click(screen.getByRole('button', { name: 'Search' }))

    await waitFor(() => {
      expect(mockedGet).toHaveBeenCalledWith(
        '/api/superadmin/admins/',
        expect.objectContaining({
          params: expect.objectContaining({ search: 'alice', page: 1, page_size: 20 }),
        }),
      )
    })

    // Include deleted shows Bob Admin without Deactivate/Remove buttons
    await user.click(screen.getByLabelText('Include deleted'))
    expect(await screen.findByText('Bob Admin')).toBeInTheDocument()
    expect(screen.getByText('Deleted')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Deactivate Bob Admin' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Remove Bob Admin' })).not.toBeInTheDocument()

    // View detail modal
    await user.click(screen.getByRole('button', { name: 'View details for Alice Admin' }))
    expect(await screen.findByRole('heading', { name: 'Admin Account Details' })).toBeInTheDocument()
    expect(mockedGet).toHaveBeenCalledWith(
      `/api/superadmin/admins/${sampleAdmin1.id}`,
      expect.objectContaining({
        headers: { Authorization: 'Bearer sa-tok-1' },
      }),
    )
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('heading', { name: 'Admin Account Details' })).not.toBeInTheDocument()
  })

  it('requires confirmation before deactivating or soft-deleting an admin and handles API conflicts', async () => {
    const user = userEvent.setup()
    mockDefaultLists()

    renderPage()
    expect(await screen.findByText('Alice Admin')).toBeInTheDocument()

    // Cancel deactivate -> no PATCH call
    await user.click(screen.getByRole('button', { name: 'Deactivate Alice Admin' }))
    expect(await screen.findByRole('heading', { name: 'Deactivate Admin account' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(mockedPatch).not.toHaveBeenCalled()

    // Confirm deactivate
    mockedPatch.mockResolvedValueOnce({ data: { ...sampleAdmin1, is_active: false } })
    await user.click(screen.getByRole('button', { name: 'Deactivate Alice Admin' }))
    await user.click(screen.getByRole('button', { name: 'Deactivate Admin' }))

    expect(await screen.findByRole('status')).toHaveTextContent('Alice Admin has been deactivated.')
    expect(mockedPatch).toHaveBeenCalledWith(
      `/api/superadmin/admins/${sampleAdmin1.id}/status`,
      { is_active: false },
      { headers: { Authorization: 'Bearer sa-tok-1' } },
    )

    // Soft-delete error keeps dialog open, then succeeds on retry
    mockedDelete.mockRejectedValueOnce(makeAxiosError(409, 'Admin is already deleted'))
    await user.click(screen.getByRole('button', { name: 'Remove Alice Admin' }))
    expect(await screen.findByRole('heading', { name: 'Remove Admin account' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Remove Admin' }))

    expect(await screen.findByText('Admin is already deleted')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Remove Admin account' })).toBeInTheDocument()

    mockedDelete.mockResolvedValueOnce({ status: 204 })
    await user.click(screen.getByRole('button', { name: 'Remove Admin' }))
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Alice Admin has been removed from active platform admins.',
    )
    expect(mockedDelete).toHaveBeenCalledWith(
      `/api/superadmin/admins/${sampleAdmin1.id}`,
      { headers: { Authorization: 'Bearer sa-tok-1' } },
    )
  })

  it('validates Invite Admin dialog, surfaces 409 conflicts, and sends invitation', async () => {
    const user = userEvent.setup()
    mockDefaultLists()

    renderPage()
    expect(await screen.findByText('Alice Admin')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Invite Admin' }))
    expect(await screen.findByRole('heading', { name: 'Invite Platform Admin' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Send Invitation' }))
    expect(screen.getByText('Enter an email address.')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Email address'), 'bad-email')
    await user.click(screen.getByRole('button', { name: 'Send Invitation' }))
    expect(screen.getByText('Enter a valid email address.')).toBeInTheDocument()

    mockedPost.mockRejectedValueOnce(makeAxiosError(409, 'Email already belongs to an existing account'))
    const emailInput = screen.getByLabelText('Email address')
    await user.clear(emailInput)
    await user.type(emailInput, 'alice@knowbase.ai')
    await user.click(screen.getByRole('button', { name: 'Send Invitation' }))

    expect(await screen.findByText('Email already belongs to an existing account')).toBeInTheDocument()
    expect(emailInput).toHaveValue('alice@knowbase.ai')

    mockedPost.mockResolvedValueOnce({
      data: {
        ...pendingInvite,
        id: 'inv-new',
        email: 'new.admin@knowbase.ai',
      },
    })
    await user.clear(emailInput)
    await user.type(emailInput, 'new.admin@knowbase.ai')
    await user.click(screen.getByRole('button', { name: 'Send Invitation' }))

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Invitation sent to new.admin@knowbase.ai.',
    )
    expect(screen.getByRole('tab', { name: /Invitations/i })).toHaveAttribute('aria-selected', 'true')
    expect(mockedPost).toHaveBeenLastCalledWith(
      '/api/superadmin/admins/invitations',
      { email: 'new.admin@knowbase.ai' },
      { headers: { Authorization: 'Bearer sa-tok-1' } },
    )
  })

  it('supports keyboard tab switching, invitation status filtering, resend, and revoke', async () => {
    const user = userEvent.setup()
    mockDefaultLists()

    renderPage()
    expect(await screen.findByText('Alice Admin')).toBeInTheDocument()

    const adminsTab = screen.getByRole('tab', { name: /Admin Accounts/i })
    const invitesTab = screen.getByRole('tab', { name: /Invitations/i })

    adminsTab.focus()
    await user.keyboard('{ArrowRight}')
    expect(invitesTab).toHaveAttribute('aria-selected', 'true')
    expect(invitesTab).toHaveFocus()

    const invitesPanel = screen.getByRole('tabpanel', { name: /Invitations/i })
    expect(await within(invitesPanel).findByText('pending.admin@knowbase.ai')).toBeInTheDocument()
    expect(within(invitesPanel).getByText('alice@knowbase.ai')).toBeInTheDocument()

    // Used invitation has neither Resend nor Revoke
    expect(screen.queryByRole('button', { name: 'Resend invitation to alice@knowbase.ai' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Revoke invitation for alice@knowbase.ai' })).not.toBeInTheDocument()

    // Filter invitations by status
    await user.selectOptions(screen.getByLabelText('Invitation status'), 'pending')
    await waitFor(() => {
      expect(mockedGet).toHaveBeenCalledWith(
        '/api/superadmin/admins/invitations',
        expect.objectContaining({
          params: { status: 'pending', page: 1, page_size: 20 },
        }),
      )
    })

    // Resend invitation with confirmation
    mockedPost.mockResolvedValueOnce({ data: pendingInvite })
    await user.click(screen.getByRole('button', { name: 'Resend invitation to pending.admin@knowbase.ai' }))
    expect(await screen.findByRole('heading', { name: 'Resend Admin invitation' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Resend Invitation' }))

    expect(await screen.findByRole('status')).toHaveTextContent(
      'A new invitation email has been queued for pending.admin@knowbase.ai.',
    )

    // Revoke invitation with confirmation
    mockedDelete.mockResolvedValueOnce({ status: 204 })
    await user.click(screen.getByRole('button', { name: 'Revoke invitation for pending.admin@knowbase.ai' }))
    expect(await screen.findByRole('heading', { name: 'Revoke Admin invitation' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Revoke Invitation' }))

    expect(await screen.findByRole('status')).toHaveTextContent(
      'The pending invitation for pending.admin@knowbase.ai has been revoked.',
    )
    expect(mockedDelete).toHaveBeenCalledWith(
      `/api/superadmin/admins/invitations/${pendingInvite.id}`,
      { headers: { Authorization: 'Bearer sa-tok-1' } },
    )
  })

  it('handles 500 error recovery and 401 session expiration', async () => {
    const user = userEvent.setup()
    const onSessionExpired = vi.fn()
    mockedGet.mockRejectedValue(makeAxiosError(500, 'Server unavailable'))

    renderPage(vi.fn(), onSessionExpired)

    const alerts = await screen.findAllByRole('alert')
    expect(alerts[0]).toHaveTextContent(/temporarily unavailable/i)

    mockDefaultLists()
    await user.click(screen.getAllByRole('button', { name: /try again/i })[0])
    expect(await screen.findByText('Alice Admin')).toBeInTheDocument()

    mockedGet.mockRejectedValue(makeAxiosError(401, 'Invalid credentials'))
    await user.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(onSessionExpired).toHaveBeenCalled())
  })
})
