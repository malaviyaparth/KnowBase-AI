import { MemoryRouter } from 'react-router-dom'
import { AxiosError, AxiosHeaders } from 'axios'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { LoginMembership, LoginUser } from '../../api/auth.js'
import * as departmentsApi from '../../features/departments/api.js'
import type { Department } from '../../features/departments/api.js'
import * as membersApi from '../../features/members/api.js'
import type { Member, MemberListResponse } from '../../features/members/api.js'
import MemberManagementPage from './MemberManagementPage.js'

vi.mock('../../features/departments/api.js', () => ({ listDepartments: vi.fn() }))
vi.mock('../../features/members/api.js', () => ({
  getMember: vi.fn(),
  listMembers: vi.fn(),
  removeMember: vi.fn(),
  setMemberStatus: vi.fn(),
}))

const mockedDepartments = vi.mocked(departmentsApi)
const mockedMembers = vi.mocked(membersApi)
const user: LoginUser = {
  id: 'actor-user', username: 'owner', email: 'owner@acme.test', full_name: 'Avery Owner',
  role: null, organization_id: null, department_id: null,
}

const departments: Department[] = [
  { id: 'dept-eng', organization_id: 'org-a', name: 'Engineering', description: null, is_active: true, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' },
  { id: 'dept-sales', organization_id: 'org-a', name: 'Sales', description: null, is_active: true, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' },
]

function member(overrides: Partial<Member> = {}): Member {
  return {
    id: 'membership-employee', user_id: 'employee-user', organization_id: 'org-a', username: 'jordan',
    email: 'jordan@acme.test', full_name: 'Jordan Employee', role: 'Employee', department_id: 'dept-eng',
    department_name: 'Engineering', is_active: true, created_at: '2025-09-10T10:00:00Z', updated_at: '2026-05-10T10:00:00Z',
    ...overrides,
  }
}

const employee = member()
const otherEmployee = member({ id: 'membership-employee-2', user_id: 'employee-user-2', username: 'sam', email: 'sam@acme.test', full_name: 'Sam Employee', department_id: 'dept-sales', department_name: 'Sales' })
const hrMember = member({ id: 'membership-hr', user_id: 'hr-user', username: 'hr', email: 'hr@acme.test', full_name: 'Harper HR', role: 'HR', department_id: null, department_name: null })
const ownerMember = member({ id: 'membership-owner', user_id: 'owner-user', username: 'company-owner', email: 'company-owner@acme.test', full_name: 'Company Owner', role: 'CompanyOwner', department_id: null, department_name: null })
const selfMember = member({ id: 'membership-self', user_id: 'actor-user', username: 'owner', email: 'owner@acme.test', full_name: 'Avery Owner', role: 'CompanyOwner', department_id: null, department_name: null })

function list(items: Member[] = [employee], total = items.length, page = 1): MemberListResponse {
  return { items, total, page, page_size: 20 }
}

function membership(role: string, departmentId: string | null = null): LoginMembership {
  return { organization_id: 'org-a', name: 'Acme Research', role, department_id: departmentId }
}

function makeAxiosError(status: number, detail: string): AxiosError {
  const headers = new AxiosHeaders()
  return new AxiosError(`HTTP ${status}`, AxiosError.ERR_BAD_REQUEST, undefined, undefined, {
    status, statusText: String(status), headers, config: { headers }, data: { detail },
  })
}

function renderPage(role = 'CompanyOwner', departmentId: string | null = null, onSessionExpired = vi.fn()) {
  return render(
    <MemoryRouter initialEntries={['/org/members']}>
      <MemberManagementPage
        accessToken="selected-org-token"
        user={user}
        membership={membership(role, departmentId)}
        onLogout={vi.fn()}
        onSessionExpired={onSessionExpired}
      />
    </MemoryRouter>,
  )
}

describe('MemberManagementPage (Module 16)', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mockedDepartments.listDepartments.mockResolvedValue({ items: departments, total: 2, page: 1, page_size: 100 })
    mockedMembers.listMembers.mockResolvedValue(list())
    mockedMembers.getMember.mockResolvedValue(employee)
    mockedMembers.setMemberStatus.mockResolvedValue(member({ is_active: false }))
    mockedMembers.removeMember.mockResolvedValue(undefined)
  })

  it('loads authorized organization members, department filters, and active workspace navigation', async () => {
    renderPage()
    expect(await screen.findByText('Jordan Employee')).toBeInTheDocument()
    expect(mockedMembers.listMembers).toHaveBeenCalledWith('selected-org-token', { page: 1, page_size: 20 }, expect.any(AbortSignal))
    expect(mockedDepartments.listDepartments).toHaveBeenCalledWith('selected-org-token', { page: 1, page_size: 100 }, expect.any(AbortSignal))
    expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', '/org')
    expect(screen.getByRole('link', { name: 'Departments' })).toHaveAttribute('href', '/org/departments')
    expect(screen.getByRole('link', { name: 'Members' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getAllByText('Invitations').every((element) => element.closest('[aria-disabled="true"]'))).toBe(true)
    expect(screen.getAllByRole('link', { name: 'Profile' }).length).toBeGreaterThan(0)
  })

  it('searches, filters by role/status/department, and paginates using API-supported parameters', async () => {
    const userEvents = userEvent.setup()
    mockedMembers.listMembers
      .mockResolvedValueOnce(list([employee], 41, 1))
      .mockResolvedValueOnce(list([employee], 41, 1))
      .mockResolvedValue(list([otherEmployee], 41, 2))
    renderPage()
    await screen.findByText('Jordan Employee')
    await userEvents.type(screen.getByRole('searchbox', { name: 'Search members' }), 'Jordan')
    await userEvents.selectOptions(screen.getByLabelText('Role'), 'Employee')
    await userEvents.selectOptions(screen.getByLabelText('Department'), 'dept-eng')
    await userEvents.selectOptions(screen.getByLabelText('Membership status'), 'active')
    await userEvents.click(screen.getByRole('button', { name: 'Apply filters' }))
    await waitFor(() => expect(mockedMembers.listMembers).toHaveBeenLastCalledWith(
      'selected-org-token',
      { page: 1, page_size: 20, search: 'Jordan', role: 'Employee', department_id: 'dept-eng', is_active: true },
      expect.any(AbortSignal),
    ))
    expect(mockedMembers.listMembers.mock.calls.at(-1)?.[1]).not.toHaveProperty('organization_id')
    await userEvents.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() => expect(mockedMembers.listMembers).toHaveBeenLastCalledWith(
      'selected-org-token',
      { page: 2, page_size: 20, search: 'Jordan', role: 'Employee', department_id: 'dept-eng', is_active: true },
      expect.any(AbortSignal),
    ))
  })

  it('displays safe details from the detail endpoint without exposing credentials', async () => {
    const userEvents = userEvent.setup()
    renderPage()
    await screen.findByText('Jordan Employee')
    await userEvents.click(screen.getByRole('button', { name: 'View Jordan Employee details' }))
    const dialog = await screen.findByRole('dialog', { name: 'Member details' })
    expect(dialog).toHaveTextContent('Username')
    expect(dialog).toHaveTextContent('jordan')
    expect(dialog).toHaveTextContent('Organization role')
    expect(dialog).toHaveTextContent('Engineering')
    expect(mockedMembers.getMember).toHaveBeenCalledWith('selected-org-token', employee.id, expect.any(AbortSignal))
    expect(screen.queryByText(/password|token|credential/i)).not.toBeInTheDocument()
  })

  it('lets an owner manage non-owner, non-self memberships but prevents self and owner changes', async () => {
    mockedMembers.listMembers.mockResolvedValue(list([employee, ownerMember, selfMember, hrMember]))
    renderPage('CompanyOwner')
    await screen.findByText('Jordan Employee')
    expect(screen.getByRole('button', { name: 'Deactivate Jordan Employee' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remove Jordan Employee' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Deactivate Company Owner' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Remove Avery Owner' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit Jordan Employee' })).not.toBeInTheDocument()
  })

  it('limits HR controls to employee targets and manager controls to employees in their own department', async () => {
    mockedMembers.listMembers.mockResolvedValue(list([employee, hrMember, ownerMember]))
    const hrView = renderPage('HR')
    await screen.findByText('Jordan Employee')
    expect(screen.getByRole('button', { name: 'Deactivate Jordan Employee' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Deactivate Harper HR' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Deactivate Company Owner' })).not.toBeInTheDocument()
    hrView.unmount()

    mockedMembers.listMembers.mockResolvedValue(list([employee, otherEmployee]))
    renderPage('Manager', 'dept-eng')
    await screen.findByText('Jordan Employee')
    expect(screen.getByRole('button', { name: 'Deactivate Jordan Employee' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Deactivate Sam Employee' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Remove Sam Employee' })).not.toBeInTheDocument()
  })

  it('requires confirmation for status changes and soft removal, then refreshes the canonical list', async () => {
    const userEvents = userEvent.setup()
    renderPage()
    await screen.findByText('Jordan Employee')
    await userEvents.click(screen.getByRole('button', { name: 'Deactivate Jordan Employee' }))
    expect(await screen.findByRole('heading', { name: 'Deactivate membership?' })).toBeInTheDocument()
    expect(mockedMembers.setMemberStatus).not.toHaveBeenCalled()
    await userEvents.click(screen.getByRole('button', { name: 'Deactivate membership' }))
    await waitFor(() => expect(mockedMembers.setMemberStatus).toHaveBeenCalledWith('selected-org-token', employee.id, false))
    expect(await screen.findByRole('status')).toHaveTextContent('Jordan Employee is now inactive.')

    await userEvents.click(screen.getByRole('button', { name: 'Remove Jordan Employee' }))
    expect(await screen.findByRole('heading', { name: 'Remove member from organization?' })).toBeInTheDocument()
    expect(mockedMembers.removeMember).not.toHaveBeenCalled()
    await userEvents.click(screen.getByRole('button', { name: 'Remove member' }))
    await waitFor(() => expect(mockedMembers.removeMember).toHaveBeenCalledWith('selected-org-token', employee.id))
    expect(await screen.findByRole('status')).toHaveTextContent(/soft removal/i)
  })

  it('shows loading, empty, permission, validation and session-expiry states', async () => {
    mockedMembers.listMembers.mockImplementation(() => new Promise(() => {}))
    const pendingView = renderPage()
    expect(screen.getByRole('status', { name: 'Loading members' })).toHaveAttribute('aria-busy', 'true')
    pendingView.unmount()

    mockedMembers.listMembers.mockResolvedValueOnce(list([], 0))
    const emptyView = renderPage()
    expect(await screen.findByText('No members in your access scope')).toBeInTheDocument()
    emptyView.unmount()

    const onSessionExpired = vi.fn()
    mockedMembers.listMembers.mockRejectedValueOnce(makeAxiosError(403, 'Forbidden'))
    const forbiddenView = renderPage('Manager', 'dept-eng', onSessionExpired)
    expect(await screen.findByRole('alert')).toHaveTextContent('Forbidden')
    expect(onSessionExpired).not.toHaveBeenCalled()
    forbiddenView.unmount()

    mockedMembers.listMembers.mockRejectedValueOnce(makeAxiosError(401, 'Expired'))
    renderPage('HR', null, onSessionExpired)
    await waitFor(() => expect(onSessionExpired).toHaveBeenCalledTimes(1))
  })

  it('does not make member or department requests for an Employee page context', () => {
    renderPage('Employee', 'dept-eng')
    expect(mockedMembers.listMembers).not.toHaveBeenCalled()
    expect(mockedDepartments.listDepartments).not.toHaveBeenCalled()
  })
})
