import { MemoryRouter } from 'react-router-dom'
import { AxiosError, AxiosHeaders } from 'axios'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { LoginMembership, LoginUser } from '../../api/auth.js'
import * as departmentApi from '../../features/departments/api.js'
import type { Department, DepartmentListResponse } from '../../features/departments/api.js'
import DepartmentManagementPage from './DepartmentManagementPage.js'

vi.mock('../../features/departments/api.js', () => ({
  createDepartment: vi.fn(),
  getDepartment: vi.fn(),
  listDepartments: vi.fn(),
  setDepartmentStatus: vi.fn(),
  updateDepartment: vi.fn(),
}))

const mockedApi = vi.mocked(departmentApi)
const user: LoginUser = {
  id: 'user-1', username: 'member', email: 'member@acme.test', full_name: 'Riley Member',
  role: null, organization_id: null, department_id: null,
}

const department: Department = {
  id: 'dept-1', organization_id: 'org-1', name: 'Engineering', description: 'Product engineering team',
  is_active: true, created_at: '2026-01-01T12:00:00Z', updated_at: '2026-06-01T12:00:00Z',
}

function makeList(items: Department[] = [department], total = items.length, page = 1): DepartmentListResponse {
  return { items, total, page, page_size: 20 }
}

function membership(role: string, departmentId: string | null = null): LoginMembership {
  return { organization_id: 'org-1', name: 'Acme Research', role, department_id: departmentId }
}

function makeAxiosError(status: number, detail: string): AxiosError {
  const headers = new AxiosHeaders()
  return new AxiosError(`HTTP ${status}`, AxiosError.ERR_BAD_REQUEST, undefined, undefined, {
    status,
    statusText: String(status),
    headers,
    config: { headers },
    data: { detail },
  })
}

function renderPage(role = 'CompanyOwner', departmentId: string | null = null, onSessionExpired = vi.fn()) {
  return render(
    <MemoryRouter initialEntries={['/org/departments']}>
      <DepartmentManagementPage
        accessToken="selected-org-token"
        user={user}
        membership={membership(role, departmentId)}
        onLogout={vi.fn()}
        onSessionExpired={onSessionExpired}
      />
    </MemoryRouter>,
  )
}

describe('DepartmentManagementPage (Module 15)', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mockedApi.listDepartments.mockResolvedValue(makeList())
    mockedApi.getDepartment.mockResolvedValue(department)
    mockedApi.createDepartment.mockResolvedValue(department)
    mockedApi.updateDepartment.mockResolvedValue(department)
    mockedApi.setDepartmentStatus.mockResolvedValue(department)
  })

  it('loads selected-organization departments and exposes workspace navigation', async () => {
    renderPage()

    expect(await screen.findByText('Engineering')).toBeInTheDocument()
    expect(mockedApi.listDepartments).toHaveBeenCalledWith(
      'selected-org-token',
      { page: 1, page_size: 20 },
      expect.any(AbortSignal),
    )
    expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', '/org')
    expect(screen.getByRole('link', { name: 'Departments' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getAllByRole('link', { name: 'Profile' }).length).toBeGreaterThan(0)
    expect(screen.getAllByText('Members').every((element) => element.closest('[aria-disabled="true"]'))).toBe(true)
    expect(screen.getAllByText('Invitations').every((element) => element.closest('[aria-disabled="true"]'))).toBe(true)
    expect(document.title).toBe('Acme Research Departments · KnowBase AI')
  })

  it('searches and paginates using backend query parameters without supplying an organization ID', async () => {
    const userEvents = userEvent.setup()
    mockedApi.listDepartments
      .mockResolvedValueOnce(makeList([department], 41, 1))
      .mockResolvedValueOnce(makeList([department], 41, 1))
      .mockResolvedValue(makeList([{ ...department, id: 'dept-2', name: 'Research' }], 41, 2))
    renderPage()
    await screen.findByText('Engineering')

    await userEvents.type(screen.getByRole('searchbox', { name: 'Search departments' }), 'Research')
    await userEvents.click(screen.getByRole('button', { name: 'Search' }))
    await waitFor(() => expect(mockedApi.listDepartments).toHaveBeenLastCalledWith(
      'selected-org-token',
      { page: 1, page_size: 20, search: 'Research' },
      expect.any(AbortSignal),
    ))
    expect(mockedApi.listDepartments.mock.calls.at(-1)?.[1]).not.toHaveProperty('organization_id')

    await userEvents.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() => expect(mockedApi.listDepartments).toHaveBeenLastCalledWith(
      'selected-org-token',
      { page: 2, page_size: 20, search: 'Research' },
      expect.any(AbortSignal),
    ))
  })

  it('filters active status through the existing backend query parameter', async () => {
    const userEvents = userEvent.setup()
    renderPage('HR')
    await screen.findByText('Engineering')
    await userEvents.selectOptions(screen.getByLabelText('Status'), 'inactive')
    await waitFor(() => expect(mockedApi.listDepartments).toHaveBeenLastCalledWith(
      'selected-org-token',
      { page: 1, page_size: 20, is_active: false },
      expect.any(AbortSignal),
    ))
  })

  it('shows an accessible initial loading state while the list request is pending', () => {
    mockedApi.listDepartments.mockImplementation(() => new Promise(() => {}))
    const view = renderPage()
    expect(screen.getByRole('status', { name: 'Loading departments' })).toHaveAttribute('aria-busy', 'true')
    view.unmount()
  })

  it('creates departments with trimmed values and required-name validation', async () => {
    const userEvents = userEvent.setup()
    renderPage('HR')
    await screen.findByText('Engineering')
    await userEvents.click(screen.getByRole('button', { name: 'Create department' }))
    await userEvents.click(screen.getAllByRole('button', { name: 'Create department' }).at(-1)!)
    expect(await screen.findByText('Enter a department name.')).toBeInTheDocument()
    expect(mockedApi.createDepartment).not.toHaveBeenCalled()

    await userEvents.type(screen.getByLabelText(/Department name/), '  People Operations  ')
    await userEvents.type(screen.getByLabelText(/Description/), '  People team  ')
    await userEvents.click(screen.getAllByRole('button', { name: 'Create department' }).at(-1)!)
    await waitFor(() => expect(mockedApi.createDepartment).toHaveBeenCalledWith(
      'selected-org-token',
      { name: 'People Operations', description: 'People team' },
    ))
    expect(await screen.findByRole('status')).toHaveTextContent('Department created successfully.')
  })

  it('edits existing values and displays department details from the detail endpoint', async () => {
    const userEvents = userEvent.setup()
    renderPage()
    await screen.findByText('Engineering')
    await userEvents.click(screen.getByRole('button', { name: 'Edit Engineering' }))
    expect(screen.getByLabelText(/Department name/)).toHaveValue('Engineering')
    expect(screen.getByLabelText(/Description/)).toHaveValue('Product engineering team')
    await userEvents.clear(screen.getByLabelText(/Department name/))
    await userEvents.type(screen.getByLabelText(/Department name/), 'Platform')
    await userEvents.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(mockedApi.updateDepartment).toHaveBeenCalledWith(
      'selected-org-token',
      'dept-1',
      { name: 'Platform', description: 'Product engineering team' },
    ))

    await userEvents.click(screen.getByRole('button', { name: 'View Engineering details' }))
    expect(await screen.findByText('Created')).toBeInTheDocument()
    expect(mockedApi.getDepartment).toHaveBeenCalledWith('selected-org-token', 'dept-1', expect.any(AbortSignal))
  })

  it('requires confirmation before supported deactivation and does not offer deletion', async () => {
    const userEvents = userEvent.setup()
    renderPage()
    await screen.findByText('Engineering')
    expect(screen.queryByRole('button', { name: /delete engineering/i })).not.toBeInTheDocument()
    await userEvents.click(screen.getByRole('button', { name: 'Deactivate Engineering' }))
    expect(await screen.findByRole('heading', { name: 'Deactivate department?' })).toBeInTheDocument()
    expect(mockedApi.setDepartmentStatus).not.toHaveBeenCalled()
    await userEvents.click(screen.getByRole('button', { name: 'Deactivate department' }))
    await waitFor(() => expect(mockedApi.setDepartmentStatus).toHaveBeenCalledWith('selected-org-token', 'dept-1', false))
    expect(await screen.findByRole('status')).toHaveTextContent('Engineering deactivated successfully.')
  })

  it('limits Manager to read-only department actions and exposes only its server-scoped list', async () => {
    renderPage('Manager', 'dept-1')
    expect(await screen.findByText('Engineering')).toBeInTheDocument()
    expect(mockedApi.listDepartments).toHaveBeenCalledWith(
      'selected-org-token',
      { page: 1, page_size: 20 },
      expect.any(AbortSignal),
    )
    expect(screen.getByRole('button', { name: 'View Engineering details' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Create department' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit Engineering' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Deactivate Engineering' })).not.toBeInTheDocument()
  })

  it('shows empty, validation-conflict, load-error and session-expiry states', async () => {
    mockedApi.listDepartments.mockResolvedValueOnce(makeList([], 0))
    const userEvents = userEvent.setup()
    const onSessionExpired = vi.fn()
    let view = renderPage('CompanyOwner', null, onSessionExpired)
    expect(await screen.findByText('No departments yet')).toBeInTheDocument()
    view.unmount()

    mockedApi.listDepartments.mockResolvedValueOnce(makeList())
    mockedApi.createDepartment.mockRejectedValueOnce(makeAxiosError(409, 'Department name already exists in this organization'))
    view = renderPage('CompanyOwner')
    await screen.findByText('Engineering')
    await userEvents.click(screen.getByRole('button', { name: 'Create department' }))
    await userEvents.type(screen.getByLabelText(/Department name/), 'Engineering')
    await userEvents.click(screen.getAllByRole('button', { name: 'Create department' }).at(-1)!)
    expect(await screen.findByRole('alert')).toHaveTextContent('Department name already exists in this organization')
    expect(screen.getByLabelText(/Department name/)).toHaveValue('Engineering')
    view.unmount()

    mockedApi.listDepartments.mockRejectedValueOnce(makeAxiosError(500, 'Departments unavailable'))
    view = renderPage()
    expect(await screen.findByRole('alert')).toHaveTextContent('temporarily unavailable')
    view.unmount()

    mockedApi.listDepartments.mockRejectedValueOnce(makeAxiosError(401, 'Expired'))
    renderPage('HR', null, onSessionExpired)
    await waitFor(() => expect(onSessionExpired).toHaveBeenCalledTimes(1))
  })
})