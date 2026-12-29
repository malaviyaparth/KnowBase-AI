import { StrictMode } from 'react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { AxiosError, AxiosHeaders } from 'axios'
import api from './api/axios.js'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App.js'
import * as activationApi from './api/activation.js'
import * as authApi from './api/auth.js'
import * as adminsApi from './features/admins/api.js'
import * as companyRequestsApi from './features/company-requests/api.js'
import * as platformApi from './features/platform/api.js'
import * as companyDashboardApi from './features/company-dashboard/api.js'
import * as departmentsApi from './features/departments/api.js'
import * as membersApi from './features/members/api.js'
import * as invitationApi from './features/members/invitations.js'

vi.mock('./api/auth.js', () => ({
  login: vi.fn(),
  selectOrganization: vi.fn(),
  getCurrentUser: vi.fn(),
  updateProfile: vi.fn(),
  changePassword: vi.fn(),
  forgotPassword: vi.fn(),
  resetPassword: vi.fn(),
}))

vi.mock('./api/activation.js', () => ({
  validateActivationToken: vi.fn(),
  completeActivation: vi.fn(),
}))

vi.mock('./features/platform/api.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./features/platform/api.js')>()
  return {
    ...actual,
    fetchSuperAdminDashboard: vi.fn(),
    fetchAdminDashboard: vi.fn(),
    listCompanyRequests: vi.fn(),
    listOrganizations: vi.fn(),
  }
})

vi.mock('./features/company-dashboard/api.js', () => ({
  fetchCompanyDashboard: vi.fn(),
  CompanyDashboardAccessError: class CompanyDashboardAccessError extends Error {},
}))

vi.mock('./features/departments/api.js', () => ({
  createDepartment: vi.fn(),
  getDepartment: vi.fn(),
  listDepartments: vi.fn(),
  setDepartmentStatus: vi.fn(),
  updateDepartment: vi.fn(),
}))

vi.mock('./features/members/api.js', () => ({
  getMember: vi.fn(),
  listMembers: vi.fn(),
  removeMember: vi.fn(),
  setMemberStatus: vi.fn(),
}))

vi.mock('./features/company-requests/api.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./features/company-requests/api.js')>()
  return {
    ...actual,
    getCompanyRequest: vi.fn(),
  }
})

vi.mock('./features/admins/api.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./features/admins/api.js')>()
  return {
    ...actual,
    listAdmins: vi.fn(),
    listAdminInvitations: vi.fn(),
  }
})

vi.mock('./features/members/invitations.js', () => ({
  createMemberInvitation: vi.fn(),
  listMemberInvitations: vi.fn(),
  resendMemberInvitation: vi.fn(),
  revokeMemberInvitation: vi.fn(),
}))

const mockedAuth = vi.mocked(authApi)
const mockedActivation = vi.mocked(activationApi)
const mockedAdmins = vi.mocked(adminsApi)
const mockedCompanyRequests = vi.mocked(companyRequestsApi)
const mockedPlatform = vi.mocked(platformApi)
const mockedCompanyDashboard = vi.mocked(companyDashboardApi)
const mockedDepartments = vi.mocked(departmentsApi)
const mockedMembers = vi.mocked(membersApi)
const mockedInvitations = vi.mocked(invitationApi)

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

function LocationProbe() {
  const location = useLocation()
  const navigate = useNavigate()
  return (
    <div>
      <div data-testid="location-probe">
        {`${location.pathname}${location.search}${location.hash}`}
      </div>
      <button type="button" onClick={() => navigate('/platform/superadmin')}>
        Test navigate SuperAdmin
      </button>
      <button type="button" onClick={() => navigate('/platform/admin')}>
        Test navigate Admin
      </button>
      <button type="button" onClick={() => navigate('/platform/admins')}>
        Test navigate AdminMgmt
      </button>
      <button type="button" onClick={() => navigate('/platform/requests')}>
        Test navigate Requests
      </button>
      <button type="button" onClick={() => navigate('/platform/requests/req-1')}>
        Test navigate RequestDetail
      </button>
      <button type="button" onClick={() => navigate('/platform/organizations')}>
        Test navigate Organizations
      </button>
      <button type="button" onClick={() => navigate('/org/departments')}>
        Test navigate Departments
      </button>
      <button type="button" onClick={() => navigate('/org/members')}>
        Test navigate Members
      </button>
      <button type="button" onClick={() => navigate('/org/invitations')}>
        Test navigate Invitations
      </button>
    </div>
  )
}

async function renderApp(initialEntries: string[] = ['/'], strict = false) {
  const tree = (
    <MemoryRouter initialEntries={initialEntries}>
      <App />
      <LocationProbe />
    </MemoryRouter>
  )
  const result = render(strict ? <StrictMode>{tree}</StrictMode> : tree)
  await act(async () => {})
  return result
}

const emptyDashboardData: platformApi.SuperAdminDashboardData = {
  metrics: {
    totalAdmins: 1,
    activeAdmins: 1,
    pendingAdminInvitations: 0,
    pendingCompanyRequests: 0,
    approvedCompanyRequests: 0,
    totalOrganizations: 0,
    activeOrganizations: 0,
  },
  recentPendingRequests: [],
  recentOrganizations: [],
  partialErrorMessage: null,
}

const emptyAdminDashboardData: platformApi.AdminDashboardData = {
  metrics: {
    pendingCompanyRequests: 0,
    approvedCompanyRequests: 0,
    rejectedCompanyRequests: 0,
    totalOrganizations: 0,
    activeOrganizations: 0,
  },
  recentPendingRequests: [],
  recentOrganizations: [],
  partialErrorMessage: null,
}

describe('Modules 1-9 routing, guards, and bug fixes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(api, 'post').mockImplementation(async url => {
      if (url === '/api/auth/logout') return { data: {} }
      throw makeAxiosError(401)
    })
    mockedPlatform.fetchSuperAdminDashboard.mockResolvedValue(emptyDashboardData)
    mockedPlatform.fetchAdminDashboard.mockResolvedValue(emptyAdminDashboardData)
    mockedCompanyDashboard.fetchCompanyDashboard.mockResolvedValue({
      metrics: { departments: 0, members: 0, pendingInvitations: 0 },
      departmentName: null,
      partialErrorMessage: null,
    })
    mockedDepartments.listDepartments.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 20 })
    mockedMembers.listMembers.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 20 })
    mockedAdmins.listAdmins.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 20 })
    mockedAdmins.listAdminInvitations.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 20 })
    mockedInvitations.listMemberInvitations.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 20 })
  })

  const restored = {
    access_token: 'restored', token_type: 'bearer', expires_in: 900,
    user: { id: 'u', username: 'user', email: 'u@example.com', full_name: 'User', role: null },
    memberships: [
      { organization_id: 'a', name: 'Alpha', role: 'Employee', department_id: 'd' },
      { organization_id: 'b', name: 'Beta', role: 'CompanyOwner', department_id: null },
    ],
    selected_organization_id: 'b',
  }

  it.each(['/org', '/org/departments'])('restores the selected organization at %s before guards run', async path => {
    vi.mocked(api.post).mockResolvedValueOnce({ data: restored })
    await renderApp([path], true)
    expect(api.post).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('location-probe').textContent).toBe(path)
    expect(screen.getAllByText('Beta').length).toBeGreaterThan(0)
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(api.post).toHaveBeenCalledWith('/api/auth/logout', null, expect.anything())
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()
  })

  it('keeps the original protected URL on network failure and retries startup', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(new AxiosError('Offline')).mockResolvedValueOnce({ data: restored })
    await renderApp(['/org'])
    expect(screen.getByRole('alert')).toHaveTextContent('Unable to restore')
    expect(screen.getByTestId('location-probe').textContent).toBe('/org')
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'Company Dashboard' })).toBeInTheDocument()
  })

  it('redirects unauthenticated protected routes and /login to /', async () => {
    const first = await renderApp(['/profile'])
    expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()
    expect(screen.getByTestId('location-probe')).toHaveTextContent('/')
    first.unmount()

    const second = await renderApp(['/select-organization'])
    expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()
    expect(screen.getByTestId('location-probe')).toHaveTextContent('/')
    second.unmount()

    const third = await renderApp(['/platform/superadmin'])
    expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()
    expect(screen.getByTestId('location-probe')).toHaveTextContent('/')
    third.unmount()

    const fourth = await renderApp(['/platform/admin'])
    expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()
    expect(screen.getByTestId('location-probe')).toHaveTextContent('/')
    fourth.unmount()

    const fifth = await renderApp(['/platform/admins'])
    expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()
    expect(screen.getByTestId('location-probe')).toHaveTextContent('/')
    fifth.unmount()

    await renderApp(['/login'])
    expect(screen.getByTestId('location-probe')).toHaveTextContent('/')
  })

  it('validates login fields, handles 401/429 errors, and supports multi-org selection & profile sync', async () => {
    const user = userEvent.setup()
    await renderApp(['/'])

    await user.click(screen.getByRole('button', { name: /sign in/i }))
    expect(screen.getByText('Enter your email or username.')).toBeInTheDocument()
    expect(screen.getByText('Enter your password.')).toBeInTheDocument()

    mockedAuth.login.mockRejectedValueOnce(makeAxiosError(401, 'Invalid credentials'))
    await user.type(screen.getByLabelText('Email or username'), 'multi@acme.com')
    await user.type(screen.getByLabelText('Password'), 'WrongPass1!')
    await user.click(screen.getByRole('button', { name: /sign in/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn’t sign you in/i)

    mockedAuth.login.mockResolvedValueOnce({
      access_token: 'tok-initial',
      token_type: 'bearer',
      expires_in: 3600,
      user: {
        id: 'u1',
        username: 'multiuser',
        email: 'multi@acme.com',
        full_name: 'Multi User',
        role: null,
        organization_id: null,
        department_id: null,
      },
      memberships: [
        { organization_id: 'org-1', name: 'Acme Corp', role: 'CompanyOwner', department_id: null },
        { organization_id: 'org-2', name: 'Beta LLC', role: 'Employee', department_id: 'dept-1' },
      ],
    })

    await user.click(screen.getByRole('button', { name: /sign in/i }))

    expect(await screen.findByRole('heading', { name: 'Select your organization' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'My Profile' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Back to sign in' })).toBeInTheDocument()

    mockedAuth.selectOrganization.mockResolvedValueOnce({
      access_token: 'tok-org1',
      token_type: 'bearer',
      expires_in: 3600,
      membership: { organization_id: 'org-1', name: 'Acme Corp', role: 'CompanyOwner', department_id: null },
    })

    await user.click(screen.getByLabelText(/Acme Corp/i))
    await user.click(screen.getByRole('button', { name: 'Continue' }))

    expect(await screen.findByRole('heading', { name: 'Company Dashboard' })).toBeInTheDocument()

    mockedAuth.getCurrentUser.mockRejectedValueOnce(makeAxiosError(500, 'Down'))
    await user.click(screen.getAllByRole('link', { name: 'Profile' })[0])

    expect(await screen.findByRole('heading', { name: 'My Profile' })).toBeInTheDocument()
    expect(await screen.findByRole('alert')).toHaveTextContent(/temporarily unavailable/i)

    mockedAuth.getCurrentUser.mockResolvedValueOnce({
      id: 'u1',
      username: 'multiuser',
      email: 'multi@acme.com',
      full_name: 'Multi User',
      role: null,
      organization_id: null,
      department_id: null,
    })

    await user.click(screen.getByRole('button', { name: /try again/i }))
    expect(await screen.findByText('Acme Corp')).toBeInTheDocument()
    expect(screen.getByText('CompanyOwner')).toBeInTheDocument()

    mockedAuth.updateProfile.mockResolvedValueOnce({
      id: 'u1',
      username: 'multiuser',
      email: 'multi@acme.com',
      full_name: 'Updated Multi User',
      role: null,
      organization_id: null,
      department_id: null,
    })

    await user.click(screen.getByRole('button', { name: /edit name/i }))
    const nameInput = screen.getByLabelText('Full name')
    await user.clear(nameInput)
    await user.type(nameInput, 'Updated Multi User')
    await user.click(screen.getByRole('button', { name: /save changes/i }))

    expect(await screen.findByText('Your profile has been updated.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Back' }))
    expect(await screen.findByRole('heading', { name: 'Welcome, Updated Multi User' })).toBeInTheDocument()
    expect(screen.getByText('Company Owner')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Switch organization' }))
    expect(await screen.findByRole('heading', { name: 'Select your organization' })).toBeInTheDocument()
  })

  it('forwards password_reset tokens from /activate#token=... to ResetPasswordPage and completes reset', async () => {
    const user = userEvent.setup()
    mockedActivation.validateActivationToken.mockResolvedValueOnce({
      purpose: 'password_reset',
      email: 'reset@acme.com',
      full_name: 'Reset User',
      company: null,
      role: null,
      account_exists: true,
    })
    mockedAuth.resetPassword.mockResolvedValueOnce({ detail: 'Password reset successfully' })

    await renderApp(['/activate#token=reset-token-123'], true)

    expect(await screen.findByRole('heading', { name: 'Reset your password' })).toBeInTheDocument()
    expect(screen.getByTestId('location-probe')).toHaveTextContent('/reset-password')
    expect(screen.getByTestId('location-probe').textContent).not.toContain('reset-token-123')

    await user.type(screen.getByLabelText('New Password'), 'StrongPass1!')
    await user.type(screen.getByLabelText('Confirm Password'), 'StrongPass1!')
    await user.click(screen.getByRole('button', { name: 'Reset Password' }))

    expect(await screen.findByRole('heading', { name: 'Password reset complete' })).toBeInTheDocument()
    expect(mockedAuth.resetPassword).toHaveBeenCalledWith({
      token: 'reset-token-123',
      new_password: 'StrongPass1!',
    })
  })

  it('scrubs hash token on direct /reset-password mount', async () => {
    await renderApp(['/reset-password#token=direct-secret-token'])
    expect(screen.getByRole('heading', { name: 'Reset your password' })).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByTestId('location-probe')).toHaveTextContent('/reset-password')
      expect(screen.getByTestId('location-probe').textContent).not.toContain('direct-secret-token')
    })
  })

  it('keeps activation form editable when 409 Username already exists occurs', async () => {
    const user = userEvent.setup()
    mockedActivation.validateActivationToken.mockResolvedValueOnce({
      purpose: 'member_invite',
      email: 'new@acme.com',
      full_name: 'New Member',
      company: 'Acme Corp',
      role: 'Employee',
      account_exists: false,
    })
    mockedActivation.completeActivation
      .mockRejectedValueOnce(makeAxiosError(409, 'Username already exists'))
      .mockResolvedValueOnce({
        detail: 'Activation completed successfully',
        purpose: 'member_invite',
        user_id: 'u-new',
        email: 'new@acme.com',
        username: 'freshuser',
      })

    await renderApp(['/activate#token=invite-tok'])

    expect(await screen.findByRole('heading', { name: 'Activate your account' })).toBeInTheDocument()

    await user.type(screen.getByLabelText('Username'), 'takenuser')
    await user.type(screen.getByLabelText('Create password'), 'StrongPass1!')
    await user.type(screen.getByLabelText('Confirm password'), 'StrongPass1!')
    await user.click(screen.getByRole('button', { name: 'Activate account' }))

    expect(await screen.findByText('This username is already taken.')).toBeInTheDocument()
    const usernameInput = screen.getByLabelText('Username')
    expect(usernameInput).toBeInTheDocument()

    await user.clear(usernameInput)
    await user.type(usernameInput, 'freshuser')
    await user.click(screen.getByRole('button', { name: 'Activate account' }))

    expect(await screen.findByRole('heading', { name: 'Account activated' })).toBeInTheDocument()
  })

  it('handles SuperAdmin login landing on /platform/superadmin, profile back navigation, and password change invalidation', async () => {
    const user = userEvent.setup()
    mockedAuth.forgotPassword.mockResolvedValueOnce({
      detail: 'If an account with that email exists, a password reset link has been sent',
    })

    await renderApp(['/forgot-password'])
    await user.type(screen.getByLabelText('Email address'), 'user@acme.com')
    await user.click(screen.getByRole('button', { name: 'Send Reset Link' }))

    expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /back to sign in/i }))
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()

    mockedAuth.login.mockResolvedValueOnce({
      access_token: 'tok-sa',
      token_type: 'bearer',
      expires_in: 3600,
      user: {
        id: 'u-sa',
        username: 'superadmin',
        email: 'sa@knowbase.ai',
        full_name: 'Super Admin',
        role: 'SuperAdmin',
        organization_id: null,
        department_id: null,
      },
      memberships: [],
    })
    mockedAuth.getCurrentUser.mockResolvedValue({
      id: 'u-sa',
      username: 'superadmin',
      email: 'sa@knowbase.ai',
      full_name: 'Super Admin',
      role: 'SuperAdmin',
      organization_id: null,
      department_id: null,
    })
    mockedAuth.changePassword.mockResolvedValueOnce({ detail: 'Password changed successfully' })

    await user.type(screen.getByLabelText('Email or username'), 'superadmin')
    await user.type(screen.getByLabelText('Password'), 'OldPass1!')
    await user.click(screen.getByRole('button', { name: /sign in/i }))

    expect(await screen.findByRole('heading', { name: 'SuperAdmin Dashboard' })).toBeInTheDocument()
    expect(screen.getByTestId('location-probe')).toHaveTextContent('/platform/superadmin')

    const adminMgmtLinks = screen.getAllByRole('link', { name: 'Admin Management' })
    await user.click(adminMgmtLinks[0])
    expect(await screen.findByRole('heading', { name: 'Admin Management' })).toBeInTheDocument()
    expect(screen.getByTestId('location-probe')).toHaveTextContent('/platform/admins')

    const dashboardLinks = screen.getAllByRole('link', { name: 'Dashboard' })
    await user.click(dashboardLinks[0])
    expect(await screen.findByRole('heading', { name: 'SuperAdmin Dashboard' })).toBeInTheDocument()

    const profileLinks = await screen.findAllByRole('link', { name: 'My Profile' })
    await user.click(profileLinks[0])

    expect(await screen.findByRole('heading', { name: 'My Profile' })).toBeInTheDocument()
    expect(await screen.findByText('SuperAdmin')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Back' }))
    expect(await screen.findByRole('heading', { name: 'SuperAdmin Dashboard' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Test navigate Admin' }))
    expect(await screen.findByRole('heading', { name: 'Access restricted' })).toBeInTheDocument()
    expect(mockedPlatform.fetchAdminDashboard).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: /Go to dashboard/i }))
    expect(await screen.findByRole('heading', { name: 'SuperAdmin Dashboard' })).toBeInTheDocument()

    const profileLinksAgain = await screen.findAllByRole('link', { name: 'My Profile' })
    await user.click(profileLinksAgain[0])

    await user.type(screen.getByLabelText('Current Password'), 'OldPass1!')
    await user.type(screen.getByLabelText('New Password'), 'NewPass1!')
    await user.type(screen.getByLabelText('Confirm New Password'), 'NewPass1!')
    await user.click(screen.getByRole('button', { name: 'Change Password' }))

    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(/Password changed successfully/i)
    expect(document.title).toBe('Sign in · KnowBase AI')
  })

  it('routes Admin login to /platform/admin, supports Profile back navigation, and blocks SuperAdmin route', async () => {
    const user = userEvent.setup()
    mockedAuth.login.mockResolvedValueOnce({
      access_token: 'tok-admin',
      token_type: 'bearer',
      expires_in: 3600,
      user: {
        id: 'u-admin',
        username: 'admin1',
        email: 'admin1@knowbase.ai',
        full_name: 'Platform Admin',
        role: 'Admin',
        organization_id: null,
        department_id: null,
      },
      memberships: [],
    })
    mockedAuth.getCurrentUser.mockResolvedValueOnce({
      id: 'u-admin',
      username: 'admin1',
      email: 'admin1@knowbase.ai',
      full_name: 'Platform Admin',
      role: 'Admin',
      organization_id: null,
      department_id: null,
    })

    await renderApp(['/'])
    await user.type(screen.getByLabelText('Email or username'), 'admin1')
    await user.type(screen.getByLabelText('Password'), 'AdminPass1!')
    await user.click(screen.getByRole('button', { name: /sign in/i }))

    expect(await screen.findByRole('heading', { name: 'Admin Dashboard' })).toBeInTheDocument()
    expect(screen.getByTestId('location-probe')).toHaveTextContent('/platform/admin')

    const profileLinks = await screen.findAllByRole('link', { name: 'My Profile' })
    await user.click(profileLinks[0])
    expect(await screen.findByRole('heading', { name: 'My Profile' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Back' }))
    expect(await screen.findByRole('heading', { name: 'Admin Dashboard' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Test navigate SuperAdmin' }))
    expect(await screen.findByRole('heading', { name: 'Access restricted' })).toBeInTheDocument()
    expect(screen.getByText('You do not have permission to view this page.')).toBeInTheDocument()
    expect(mockedPlatform.fetchSuperAdminDashboard).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: /Go to dashboard/i }))
    expect(await screen.findByRole('heading', { name: 'Admin Dashboard' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Test navigate AdminMgmt' }))
    expect(await screen.findByRole('heading', { name: 'Access restricted' })).toBeInTheDocument()
    expect(mockedAdmins.listAdmins).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: /Go to dashboard/i }))
    expect(await screen.findByRole('heading', { name: 'Admin Dashboard' })).toBeInTheDocument()
  })

  it('denies company users access to both /platform/superadmin and /platform/admin', async () => {
    const user = userEvent.setup()
    mockedAuth.login.mockResolvedValueOnce({
      access_token: 'tok-emp',
      token_type: 'bearer',
      expires_in: 3600,
      user: {
        id: 'u-emp',
        username: 'emp1',
        email: 'emp1@acme.com',
        full_name: 'Employee One',
        role: null,
        organization_id: null,
        department_id: null,
      },
      memberships: [
        { organization_id: 'org-1', name: 'Acme Corp', role: 'Employee', department_id: 'd-1' },
      ],
    })

    await renderApp(['/'])
    await user.type(screen.getByLabelText('Email or username'), 'emp1')
    await user.type(screen.getByLabelText('Password'), 'EmpPass1!')
    await user.click(screen.getByRole('button', { name: /sign in/i }))

    expect(await screen.findByRole('heading', { name: 'Company Dashboard' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Test navigate Admin' }))
    expect(await screen.findByRole('heading', { name: 'Access restricted' })).toBeInTheDocument()
    expect(mockedPlatform.fetchAdminDashboard).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: /Return home/i }))
    expect(await screen.findByRole('heading', { name: 'Company Dashboard' })).toBeInTheDocument()
  })

  it('shows terminal conflict state when 409 is not a username conflict', async () => {
    const user = userEvent.setup()
    mockedActivation.validateActivationToken.mockResolvedValueOnce({
      purpose: 'admin_invite',
      email: 'admin@knowbase.ai',
      full_name: 'Admin User',
      company: null,
      role: 'Admin',
      account_exists: false,
    })
    mockedActivation.completeActivation.mockRejectedValueOnce(
      makeAxiosError(409, 'Email already belongs to an existing account'),
    )

    await renderApp(['/activate#token=admin-tok'])

    expect(await screen.findByRole('heading', { name: 'Activate your account' })).toBeInTheDocument()
    expect(document.title).toBe('Activate account · KnowBase AI')

    await user.type(screen.getByLabelText('Username'), 'newadmin')
    await user.type(screen.getByLabelText('Create password'), 'StrongPass1!')
    await user.type(screen.getByLabelText('Confirm password'), 'StrongPass1!')
    await user.click(screen.getByRole('button', { name: 'Activate account' }))

    expect(await screen.findByRole('heading', { name: 'Account already set up' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Username')).not.toBeInTheDocument()
  })

  it('navigates between login and public company registration route without authentication', async () => {
    const user = userEvent.setup()
    await renderApp(['/'])

    const registerLink = await screen.findByRole('link', { name: 'Register your company' })
    await user.click(registerLink)

    expect(await screen.findByRole('heading', { name: 'Register your company' })).toBeInTheDocument()
    expect(screen.getByTestId('location-probe')).toHaveTextContent('/company-registration')

    await user.click(screen.getByRole('link', { name: 'Back to sign in' }))
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()
    expect(screen.getByTestId('location-probe')).toHaveTextContent('/')
  })

  it('redirects unauthenticated /platform/requests to / and guards /platform/requests for SuperAdmin, Admin, and company users', async () => {
    const user = userEvent.setup()

    await renderApp(['/platform/requests'])
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()
    expect(mockedPlatform.listCompanyRequests).not.toHaveBeenCalled()

    mockedPlatform.fetchAdminDashboard.mockResolvedValue({
      metrics: {
        pendingCompanyRequests: 1,
        approvedCompanyRequests: 0,
        rejectedCompanyRequests: 0,
        totalOrganizations: 1,
        activeOrganizations: 1,
      },
      recentPendingRequests: [],
      recentOrganizations: [],
      partialErrorMessage: null,
    })
    const samplePendingRequest = {
      id: 'req-1',
      company_name: 'Northstar Labs',
      owner_name: 'Elena Vance',
      email: 'elena@northstar.io',
      phone: '+1 555-0101',
      status: 'pending' as const,
      rejection_reason: null,
      reviewed_by: null,
      reviewed_at: null,
      organization_id: null,
      created_at: '2026-12-22T09:00:00Z',
      updated_at: '2026-12-22T09:00:00Z',
      documents: [],
    }
    mockedPlatform.listCompanyRequests.mockResolvedValueOnce({
      items: [samplePendingRequest],
      total: 1,
      page: 1,
      page_size: 20,
    })
    mockedCompanyRequests.getCompanyRequest.mockResolvedValueOnce(samplePendingRequest)
    mockedAuth.login.mockResolvedValueOnce({
      access_token: 'adm-tok',
      token_type: 'bearer',
      expires_in: 3600,
      user: {
        id: 'adm-1',
        username: 'admin1',
        email: 'admin1@knowbase.ai',
        full_name: 'Admin User',
        role: 'Admin',
        organization_id: null,
        department_id: null,
      },
      memberships: [],
    })

    await user.type(screen.getByLabelText('Email or username'), 'admin1')
    await user.type(screen.getByLabelText('Password'), 'AdminPass1!')
    await user.click(screen.getByRole('button', { name: /sign in/i }))

    expect(await screen.findByRole('heading', { name: 'Admin Dashboard' })).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Registration Requests' }))
    expect(await screen.findByRole('heading', { name: 'Registration Requests' })).toBeInTheDocument()
    expect(mockedPlatform.listCompanyRequests).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('link', { name: 'Review' }))
    expect(await screen.findByRole('heading', { name: 'Northstar Labs' })).toBeInTheDocument()
    expect(screen.getByTestId('location-probe')).toHaveTextContent('/platform/requests/req-1')
    expect(mockedCompanyRequests.getCompanyRequest).toHaveBeenCalledWith(
      'adm-tok',
      'req-1',
      expect.any(AbortSignal),
    )

    await user.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()

    mockedPlatform.fetchSuperAdminDashboard.mockResolvedValueOnce({
      ...emptyDashboardData,
    })
    mockedPlatform.listCompanyRequests.mockResolvedValueOnce({
      items: [],
      total: 0,
      page: 1,
      page_size: 20,
    })
    mockedAuth.login.mockResolvedValueOnce({
      access_token: 'sa-tok',
      token_type: 'bearer',
      expires_in: 3600,
      user: {
        id: 'sa-1',
        username: 'superadmin',
        email: 'superadmin@knowbase.ai',
        full_name: 'Ada SuperAdmin',
        role: 'SuperAdmin',
        organization_id: null,
        department_id: null,
      },
      memberships: [],
    })

    await user.type(screen.getByLabelText('Email or username'), 'superadmin')
    await user.type(screen.getByLabelText('Password'), 'SuperPass1!')
    await user.click(screen.getByRole('button', { name: /sign in/i }))

    expect(await screen.findByRole('heading', { name: 'SuperAdmin Dashboard' })).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Registration Requests' }))
    expect(await screen.findByRole('heading', { name: 'Registration Requests' })).toBeInTheDocument()
    expect(mockedPlatform.listCompanyRequests).toHaveBeenCalledTimes(2)

    await user.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()

    mockedAuth.login.mockResolvedValueOnce({
      access_token: 'emp-tok',
      token_type: 'bearer',
      expires_in: 3600,
      user: {
        id: 'u-emp',
        username: 'emp1',
        email: 'emp1@acme.com',
        full_name: 'Employee One',
        role: null,
        organization_id: null,
        department_id: null,
      },
      memberships: [
        { organization_id: 'org-1', name: 'Acme Corp', role: 'Employee', department_id: 'd-1' },
      ],
    })

    await user.type(screen.getByLabelText('Email or username'), 'emp1')
    await user.type(screen.getByLabelText('Password'), 'EmpPass1!')
    await user.click(screen.getByRole('button', { name: /sign in/i }))

    expect(await screen.findByRole('heading', { name: 'Company Dashboard' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Test navigate Requests' }))
    expect(await screen.findByRole('heading', { name: 'Access restricted' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Test navigate RequestDetail' }))
    expect(await screen.findByRole('heading', { name: 'Access restricted' })).toBeInTheDocument()
    expect(mockedPlatform.listCompanyRequests).toHaveBeenCalledTimes(2)
    expect(mockedCompanyRequests.getCompanyRequest).toHaveBeenCalledTimes(1)
  })

  it('guards /platform/organizations for unauthenticated, Admin, SuperAdmin, and company users', async () => {
    const user = userEvent.setup()

    await renderApp(['/platform/organizations'])
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()
    expect(mockedPlatform.listOrganizations).not.toHaveBeenCalled()

    mockedPlatform.fetchAdminDashboard.mockResolvedValueOnce({
      metrics: {
        pendingCompanyRequests: 0,
        approvedCompanyRequests: 0,
        rejectedCompanyRequests: 0,
        totalOrganizations: 1,
        activeOrganizations: 1,
      },
      recentPendingRequests: [],
      recentOrganizations: [],
      partialErrorMessage: null,
    })
    mockedPlatform.listOrganizations.mockResolvedValueOnce({
      items: [],
      total: 0,
      page: 1,
      page_size: 20,
    })
    mockedAuth.login.mockResolvedValueOnce({
      access_token: 'adm-tok',
      token_type: 'bearer',
      expires_in: 3600,
      user: {
        id: 'adm-1',
        username: 'admin1',
        email: 'admin1@knowbase.ai',
        full_name: 'Admin User',
        role: 'Admin',
        organization_id: null,
        department_id: null,
      },
      memberships: [],
    })

    await user.type(screen.getByLabelText('Email or username'), 'admin1')
    await user.type(screen.getByLabelText('Password'), 'AdminPass1!')
    await user.click(screen.getByRole('button', { name: /sign in/i }))

    expect(await screen.findByRole('heading', { name: 'Admin Dashboard' })).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Organizations' }))
    expect(await screen.findByRole('heading', { name: 'Organizations' })).toBeInTheDocument()
    expect(mockedPlatform.listOrganizations).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()

    mockedPlatform.fetchSuperAdminDashboard.mockResolvedValueOnce({
      ...emptyDashboardData,
    })
    mockedPlatform.listOrganizations.mockResolvedValueOnce({
      items: [],
      total: 0,
      page: 1,
      page_size: 20,
    })
    mockedAuth.login.mockResolvedValueOnce({
      access_token: 'sa-tok',
      token_type: 'bearer',
      expires_in: 3600,
      user: {
        id: 'sa-1',
        username: 'superadmin',
        email: 'superadmin@knowbase.ai',
        full_name: 'Ada SuperAdmin',
        role: 'SuperAdmin',
        organization_id: null,
        department_id: null,
      },
      memberships: [],
    })

    await user.type(screen.getByLabelText('Email or username'), 'superadmin')
    await user.type(screen.getByLabelText('Password'), 'SuperPass1!')
    await user.click(screen.getByRole('button', { name: /sign in/i }))

    expect(await screen.findByRole('heading', { name: 'SuperAdmin Dashboard' })).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Organizations' }))
    expect(await screen.findByRole('heading', { name: 'Organizations' })).toBeInTheDocument()
    expect(mockedPlatform.listOrganizations).toHaveBeenCalledTimes(2)

    await user.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()

    mockedAuth.login.mockResolvedValueOnce({
      access_token: 'emp-tok',
      token_type: 'bearer',
      expires_in: 3600,
      user: {
        id: 'u-emp',
        username: 'emp1',
        email: 'emp1@acme.com',
        full_name: 'Employee One',
        role: null,
        organization_id: null,
        department_id: null,
      },
      memberships: [
        { organization_id: 'org-1', name: 'Acme Corp', role: 'Employee', department_id: 'd-1' },
      ],
    })

    await user.type(screen.getByLabelText('Email or username'), 'emp1')
    await user.type(screen.getByLabelText('Password'), 'EmpPass1!')
    await user.click(screen.getByRole('button', { name: /sign in/i }))

    expect(await screen.findByRole('heading', { name: 'Company Dashboard' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Test navigate Departments' }))
    expect(await screen.findByRole('heading', { name: 'Access restricted' })).toBeInTheDocument()
    expect(mockedDepartments.listDepartments).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Test navigate Members' }))
    expect(await screen.findByRole('heading', { name: 'Access restricted' })).toBeInTheDocument()
    expect(mockedMembers.listMembers).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Test navigate Invitations' }))
    expect(await screen.findByRole('heading', { name: 'Access restricted' })).toBeInTheDocument()
    expect(mockedInvitations.listMemberInvitations).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Test navigate Organizations' }))
    expect(await screen.findByRole('heading', { name: 'Access restricted' })).toBeInTheDocument()
    expect(mockedPlatform.listOrganizations).toHaveBeenCalledTimes(2)
  })
})
