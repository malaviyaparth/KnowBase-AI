import { MemoryRouter } from 'react-router-dom'
import { AxiosError, AxiosHeaders } from 'axios'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { LoginMembership, LoginUser } from '../../api/auth.js'
import * as departmentApi from '../../features/departments/api.js'
import * as invitationApi from '../../features/members/invitations.js'
import MemberInvitationManagementPage from './MemberInvitationManagementPage.js'

vi.mock('../../features/departments/api.js', () => ({ listDepartments: vi.fn() }))
vi.mock('../../features/members/invitations.js', () => ({
  createMemberInvitation: vi.fn(), listMemberInvitations: vi.fn(), resendMemberInvitation: vi.fn(), revokeMemberInvitation: vi.fn(),
}))

const mockedDepartments = vi.mocked(departmentApi)
const mockedInvitations = vi.mocked(invitationApi)
const user: LoginUser = { id: 'actor', username: 'owner', email: 'owner@acme.test', full_name: 'Avery Owner', role: null, organization_id: null, department_id: null }
const departments = [{ id: 'dept-eng', organization_id: 'org-a', name: 'Engineering', description: null, is_active: true, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' }]
const invitation = { id: 'invite-1', email: 'jordan@acme.test', full_name: 'Jordan Employee', purpose: 'member_invite', status: 'pending' as const, role: 'Employee', organization_id: 'org-a', department_id: 'dept-eng', invited_by: 'owner', expires_at: '2026-12-30T00:00:00Z', used_at: null, revoked_at: null, created_at: '2026-12-27T00:00:00Z' }
function membership(role: string, departmentId: string | null = null): LoginMembership { return { organization_id: 'org-a', name: 'Acme Research', role, department_id: departmentId } }
function makeAxiosError(status: number, detail: string): AxiosError { const headers = new AxiosHeaders(); return new AxiosError(`HTTP ${status}`, AxiosError.ERR_BAD_REQUEST, undefined, undefined, { status, statusText: String(status), headers, config: { headers }, data: { detail } }) }
function renderPage(role = 'CompanyOwner', departmentId: string | null = null, onSessionExpired = vi.fn()) { return render(<MemoryRouter initialEntries={['/org/invitations']}><MemberInvitationManagementPage accessToken="selected-token" user={user} membership={membership(role, departmentId)} onLogout={vi.fn()} onSessionExpired={onSessionExpired} /></MemoryRouter>) }

describe('MemberInvitationManagementPage (Module 17)', () => {
  beforeEach(() => { vi.resetAllMocks(); mockedDepartments.listDepartments.mockResolvedValue({ items: departments, total: 1, page: 1, page_size: 100 }); mockedInvitations.listMemberInvitations.mockResolvedValue({ items: [invitation], total: 1, page: 1, page_size: 20 }); mockedInvitations.createMemberInvitation.mockResolvedValue(invitation); mockedInvitations.resendMemberInvitation.mockResolvedValue(invitation); mockedInvitations.revokeMemberInvitation.mockResolvedValue(undefined) })

  it('lists pending invitations and exposes active workspace navigation', async () => {
    renderPage(); expect(await screen.findByText('jordan@acme.test')).toBeInTheDocument(); expect(mockedInvitations.listMemberInvitations).toHaveBeenCalledWith('selected-token', { page: 1, page_size: 20 }, expect.any(AbortSignal)); expect(screen.getByRole('link', { name: 'Members' })).toHaveAttribute('href', '/org/members'); expect(screen.getByRole('link', { name: 'Invitations' })).toHaveAttribute('aria-current', 'page'); expect(document.title).toBe('Acme Research Invitations · KnowBase AI')
  })

  it('validates and sends an employee invitation with an active department', async () => {
    const events = userEvent.setup(); renderPage(); await screen.findByText('jordan@acme.test'); await events.click(screen.getByRole('button', { name: 'Invite member' })); await events.click(screen.getByRole('button', { name: 'Send invitation' })); expect(await screen.findByText('Enter an email address.')).toBeInTheDocument(); expect(mockedInvitations.createMemberInvitation).not.toHaveBeenCalled(); await events.type(screen.getByLabelText('Full name'), 'New Employee'); await events.type(screen.getByLabelText('Email address'), 'new@acme.test'); await events.selectOptions(screen.getByLabelText(/Department/), 'dept-eng'); await events.click(screen.getByRole('button', { name: 'Send invitation' })); await waitFor(() => expect(mockedInvitations.createMemberInvitation).toHaveBeenCalledWith('selected-token', { email: 'new@acme.test', full_name: 'New Employee', role: 'Employee', department_id: 'dept-eng' })); expect(await screen.findByRole('status')).toHaveTextContent('Invitation sent')
  })

  it('filters pending status and paginates when supported', async () => {
    const events = userEvent.setup()
    mockedInvitations.listMemberInvitations.mockResolvedValue({ items: [invitation], total: 21, page: 1, page_size: 20 })
    renderPage()
    await screen.findByText('jordan@acme.test')
    await events.selectOptions(screen.getByLabelText('Invitation status'), 'pending')
    await events.click(screen.getByRole('button', { name: 'Apply filter' }))
    await waitFor(() => {
      expect(mockedInvitations.listMemberInvitations).toHaveBeenLastCalledWith(
        'selected-token',
        { page: 1, page_size: 20, status: 'pending' },
        expect.any(AbortSignal),
      )
    })
    await events.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() => {
      expect(mockedInvitations.listMemberInvitations).toHaveBeenLastCalledWith(
        'selected-token',
        { page: 2, page_size: 20, status: 'pending' },
        expect.any(AbortSignal),
      )
    })
  })

  it('shows details and requires confirmation for resend and revoke', async () => {
    const events = userEvent.setup(); renderPage(); await screen.findByText('jordan@acme.test'); await events.click(screen.getByRole('button', { name: 'View invitation for jordan@acme.test' })); expect(await screen.findByRole('dialog', { name: 'Invitation details' })).toHaveTextContent('Engineering'); await events.click(screen.getByRole('button', { name: 'Close' })); await events.click(screen.getByRole('button', { name: 'Resend invitation to jordan@acme.test' })); expect(await screen.findByRole('heading', { name: 'Resend invitation email?' })).toBeInTheDocument(); await events.click(screen.getByRole('button', { name: 'Resend invitation' })); await waitFor(() => expect(mockedInvitations.resendMemberInvitation).toHaveBeenCalledWith('selected-token', 'invite-1')); await events.click(screen.getByRole('button', { name: 'Revoke invitation for jordan@acme.test' })); await events.click(screen.getByRole('button', { name: 'Revoke invitation' })); await waitFor(() => expect(mockedInvitations.revokeMemberInvitation).toHaveBeenCalledWith('selected-token', 'invite-1'))
  })

  it('restricts Manager to its department and makes no Employee calls', () => {
    const employeeView = renderPage('Employee', 'dept-eng'); expect(mockedInvitations.listMemberInvitations).not.toHaveBeenCalled(); expect(mockedDepartments.listDepartments).not.toHaveBeenCalled(); employeeView.unmount(); renderPage('Manager', 'dept-eng'); expect(mockedInvitations.listMemberInvitations).toHaveBeenCalled(); expect(screen.queryByText('Invite member')).toBeInTheDocument()
  })

  it('handles 401 session expiry and 403 without logout', async () => {
    const onSessionExpired = vi.fn(); mockedInvitations.listMemberInvitations.mockRejectedValueOnce(makeAxiosError(401, 'Expired')); renderPage('CompanyOwner', null, onSessionExpired); await waitFor(() => expect(onSessionExpired).toHaveBeenCalledTimes(1)); mockedInvitations.listMemberInvitations.mockRejectedValueOnce(makeAxiosError(403, 'Forbidden')); renderPage('HR', null, onSessionExpired); expect(await screen.findByRole('alert')).toHaveTextContent('Forbidden'); expect(onSessionExpired).toHaveBeenCalledTimes(1)
  })
})
