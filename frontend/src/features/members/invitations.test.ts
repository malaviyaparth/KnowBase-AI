import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from '../../api/axios.js'
import { createMemberInvitation, listMemberInvitations, resendMemberInvitation, revokeMemberInvitation } from './invitations.js'

vi.mock('../../api/axios.js', () => ({ default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }))

const mockedApi = vi.mocked(api)

describe('member invitation API helpers', () => {
  beforeEach(() => vi.resetAllMocks())

  it('lists pending invitations with selected-membership authorization', async () => {
    mockedApi.get.mockResolvedValueOnce({ data: { items: [], total: 0, page: 1, page_size: 20 } })
    await listMemberInvitations('selected-token', { status: 'pending', page: 1, page_size: 20 })
    expect(mockedApi.get).toHaveBeenCalledWith('/api/members/invitations', {
      headers: { Authorization: 'Bearer selected-token' }, signal: undefined,
      params: { status: 'pending', page: 1, page_size: 20 },
    })
  })

  it('creates an employee invitation with the department and no organization ID', async () => {
    const item = { id: 'invite-1', email: 'emp@acme.test', full_name: 'Employee', purpose: 'member_invite', status: 'pending', role: 'Employee', organization_id: 'org-1', department_id: 'dept-1', invited_by: 'owner', expires_at: '2026-01-02T00:00:00Z', used_at: null, revoked_at: null, created_at: '2026-01-01T00:00:00Z' }
    mockedApi.post.mockResolvedValueOnce({ data: item })
    await expect(createMemberInvitation('selected-token', { email: 'emp@acme.test', full_name: 'Employee', role: 'Employee', department_id: 'dept-1' })).resolves.toEqual(item)
    expect(mockedApi.post).toHaveBeenCalledWith('/api/members/invitations', { email: 'emp@acme.test', full_name: 'Employee', role: 'Employee', department_id: 'dept-1' }, { headers: { Authorization: 'Bearer selected-token' }, signal: undefined })
  })

  it('resends and revokes only through existing invitation endpoints', async () => {
    mockedApi.post.mockResolvedValueOnce({ data: { id: 'invite-1', status: 'pending' } })
    await resendMemberInvitation('selected-token', 'invite-1')
    expect(mockedApi.post).toHaveBeenCalledWith('/api/members/invitations/invite-1/resend', undefined, { headers: { Authorization: 'Bearer selected-token' }, signal: undefined })
    mockedApi.delete.mockResolvedValueOnce({ status: 204 })
    await revokeMemberInvitation('selected-token', 'invite-1')
    expect(mockedApi.delete).toHaveBeenCalledWith('/api/members/invitations/invite-1', { headers: { Authorization: 'Bearer selected-token' }, signal: undefined })
  })
})
