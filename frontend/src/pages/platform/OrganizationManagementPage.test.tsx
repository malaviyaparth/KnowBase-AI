import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AxiosError, AxiosHeaders } from 'axios'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from '../../api/axios.js'
import type { LoginUser } from '../../api/auth.js'
import type { OrganizationListItem } from '../../features/organizations/api.js'
import OrganizationManagementPage from './OrganizationManagementPage.js'

vi.mock('../../api/axios.js', () => ({
  default: {
    get: vi.fn(),
    patch: vi.fn(),
  },
}))

const mockedGet = vi.mocked(api.get)
const mockedPatch = vi.mocked(api.patch)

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

const activeOrg: OrganizationListItem = {
  id: 'org-1',
  name: 'Northstar Labs',
  code: 'northstar-labs',
  description: 'Primary R&D knowledge workspace',
  is_active: true,
  created_by: 'sa-1',
  created_at: '2026-12-20T09:00:00Z',
  updated_at: '2026-12-22T11:00:00Z',
}

const inactiveOrg: OrganizationListItem = {
  id: 'org-2',
  name: 'Quarry Holdings',
  code: 'quarry-holdings',
  description: null,
  is_active: false,
  created_by: 'adm-1',
  created_at: '2026-12-15T09:00:00Z',
  updated_at: '2026-12-21T14:00:00Z',
}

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

function renderOrganizationsPage(user: LoginUser = adminUser, onSessionExpired = vi.fn()) {
  return {
    onSessionExpired,
    ...render(
      <MemoryRouter initialEntries={['/platform/organizations']}>
        <Routes>
          <Route
            path="/platform/organizations"
            element={(
              <OrganizationManagementPage
                accessToken="tok-123"
                user={user}
                onLogout={vi.fn()}
                onSessionExpired={onSessionExpired}
              />
            )}
          />
        </Routes>
      </MemoryRouter>,
    ),
  }
}

describe('OrganizationManagementPage (Module 13)', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('shows loading state, renders organization fields and statuses, and supports pagination', async () => {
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
          items: [inactiveOrg],
          total: 25,
          page: 2,
          page_size: 20,
        },
      })

    renderOrganizationsPage(superAdminUser)

    expect(screen.getByText('Loading organizations…')).toBeInTheDocument()

    resolveInitial({
      data: {
        items: [activeOrg, inactiveOrg],
        total: 25,
        page: 1,
        page_size: 20,
      },
    })

    expect(await screen.findByText('Northstar Labs')).toBeInTheDocument()
    await waitFor(() => {
      expect(document.title).toBe('Organizations · KnowBase AI')
    })
    expect(screen.getByText('Primary R&D knowledge workspace')).toBeInTheDocument()
    expect(screen.getByText('northstar-labs')).toBeInTheDocument()
    expect(screen.getByText('quarry-holdings')).toBeInTheDocument()
    expect(screen.getByText('25 total')).toBeInTheDocument()
    expect(screen.getByText('Showing 1–20 of 25 organizations')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Organizations' })).toHaveAttribute(
      'aria-current',
      'page',
    )

    await user.click(screen.getByRole('button', { name: 'Next' }))

    await waitFor(() => {
      expect(mockedGet).toHaveBeenNthCalledWith(
        2,
        '/api/admin/organizations',
        expect.objectContaining({
          params: {
            is_active: undefined,
            search: undefined,
            page: 2,
            page_size: 20,
          },
        }),
      )
    })
    expect(await screen.findByText('Showing 21–25 of 25 organizations')).toBeInTheDocument()
  })

  it('supports searching by name/code, filtering by active status, and clearing filters', async () => {
    const user = userEvent.setup()
    mockedGet
      .mockResolvedValueOnce({
        data: { items: [activeOrg, inactiveOrg], total: 2, page: 1, page_size: 20 },
      })
      .mockResolvedValueOnce({
        data: { items: [inactiveOrg], total: 1, page: 1, page_size: 20 },
      })
      .mockResolvedValueOnce({
        data: { items: [], total: 0, page: 1, page_size: 20 },
      })
      .mockResolvedValueOnce({
        data: { items: [activeOrg, inactiveOrg], total: 2, page: 1, page_size: 20 },
      })

    renderOrganizationsPage(adminUser)

    expect(await screen.findByText('Northstar Labs')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Admin Management' })).not.toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Status'), 'inactive')

    await waitFor(() => {
      expect(mockedGet).toHaveBeenNthCalledWith(
        2,
        '/api/admin/organizations',
        expect.objectContaining({
          params: {
            is_active: false,
            search: undefined,
            page: 1,
            page_size: 20,
          },
        }),
      )
    })

    await user.type(screen.getByLabelText('Search'), '  missing-code  ')
    await user.click(screen.getByRole('button', { name: 'Search' }))

    await waitFor(() => {
      expect(mockedGet).toHaveBeenNthCalledWith(
        3,
        '/api/admin/organizations',
        expect.objectContaining({
          params: {
            is_active: false,
            search: 'missing-code',
            page: 1,
            page_size: 20,
          },
        }),
      )
    })

    expect(await screen.findByText('No matching organizations')).toBeInTheDocument()
    const clearButtons = screen.getAllByRole('button', { name: 'Clear filters' })
    await user.click(clearButtons[clearButtons.length - 1])

    await waitFor(() => {
      expect(mockedGet).toHaveBeenNthCalledWith(
        4,
        '/api/admin/organizations',
        expect.objectContaining({
          params: {
            is_active: undefined,
            search: undefined,
            page: 1,
            page_size: 20,
          },
        }),
      )
    })
    expect(await screen.findByText('Northstar Labs')).toBeInTheDocument()
  })

  it('requires confirmation before deactivating or activating an organization and handles action errors', async () => {
    const user = userEvent.setup()
    mockedGet
      .mockResolvedValueOnce({
        data: { items: [activeOrg, inactiveOrg], total: 2, page: 1, page_size: 20 },
      })
      .mockResolvedValueOnce({
        data: { items: [{ ...activeOrg, is_active: false }, inactiveOrg], total: 2, page: 1, page_size: 20 },
      })
      .mockResolvedValueOnce({
        data: { items: [activeOrg, inactiveOrg], total: 2, page: 1, page_size: 20 },
      })

    mockedPatch
      .mockRejectedValueOnce(makeAxiosError(404, 'Organization not found'))
      .mockResolvedValueOnce({ data: { ...activeOrg, is_active: false } })
      .mockResolvedValueOnce({ data: { ...inactiveOrg, is_active: true } })

    renderOrganizationsPage(adminUser)

    expect(await screen.findByText('Northstar Labs')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Deactivate Northstar Labs' }))
    let dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('Deactivate organization?')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus()

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(mockedPatch).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Deactivate Northstar Labs' }))
    dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Deactivate organization' }))

    expect(await within(dialog).findByText('Organization not found')).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Deactivate organization' }))
    await waitFor(() => {
      expect(mockedPatch).toHaveBeenNthCalledWith(
        2,
        '/api/admin/organizations/org-1/status',
        { is_active: false },
        { headers: { Authorization: 'Bearer tok-123' } },
      )
    })

    expect(await screen.findByText('Northstar Labs has been deactivated.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Activate Quarry Holdings' }))
    dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Activate organization' }))

    await waitFor(() => {
      expect(mockedPatch).toHaveBeenNthCalledWith(
        3,
        '/api/admin/organizations/org-2/status',
        { is_active: true },
        { headers: { Authorization: 'Bearer tok-123' } },
      )
    })
    expect(await screen.findByText('Quarry Holdings has been activated.')).toBeInTheDocument()
  })

  it('shows empty state when no organizations exist and handles network/403/401 errors', async () => {
    const user = userEvent.setup()
    const onSessionExpired = vi.fn()
    mockedGet
      .mockRejectedValueOnce(new AxiosError('Network Error'))
      .mockResolvedValueOnce({
        data: { items: [], total: 0, page: 1, page_size: 20 },
      })
      .mockRejectedValueOnce(makeAxiosError(403, 'Platform admin required'))
      .mockRejectedValueOnce(makeAxiosError(401))

    renderOrganizationsPage(superAdminUser, onSessionExpired)

    expect(
      await screen.findByText('Unable to reach KnowBase AI. Check your connection and try again.'),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('No organizations yet')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(await screen.findByText('Platform admin required')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => {
      expect(onSessionExpired).toHaveBeenCalledTimes(1)
    })
  })
})
