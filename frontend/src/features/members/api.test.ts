import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from '../../api/axios.js'
import { getMember, listMembers, removeMember, setMemberStatus } from './api.js'
import type { Member } from './api.js'

vi.mock('../../api/axios.js', () => ({ default: { get: vi.fn(), patch: vi.fn(), delete: vi.fn() } }))

const mockedApi = vi.mocked(api)
const sampleMember: Member = {
  id: 'membership-1', user_id: 'user-1', organization_id: 'org-1', username: 'member',
  email: 'member@acme.test', full_name: 'Member One', role: 'Employee', department_id: 'dept-1',
  department_name: 'Engineering', is_active: true, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-02T00:00:00Z',
}

describe('member API helpers', () => {
  beforeEach(() => vi.resetAllMocks())

  it('lists with supported filters and selected-membership authorization', async () => {
    mockedApi.get.mockResolvedValueOnce({ data: { items: [sampleMember], total: 1, page: 1, page_size: 20 } })
    const params = { page: 1, page_size: 20, search: 'Member', role: 'Employee' as const, department_id: 'dept-1', is_active: true }
    await expect(listMembers('selected-token', params)).resolves.toEqual({ items: [sampleMember], total: 1, page: 1, page_size: 20 })
    expect(mockedApi.get).toHaveBeenCalledWith('/api/members', {
      headers: { Authorization: 'Bearer selected-token' },
      signal: undefined,
      params,
    })
  })

  it('gets details by membership ID using the shared bearer-authenticated client', async () => {
    mockedApi.get.mockResolvedValueOnce({ data: sampleMember })
    await expect(getMember('selected-token', 'membership-1')).resolves.toEqual(sampleMember)
    expect(mockedApi.get).toHaveBeenCalledWith('/api/members/membership-1', {
      headers: { Authorization: 'Bearer selected-token' },
      signal: undefined,
    })
  })

  it('updates only the supported membership active status', async () => {
    mockedApi.patch.mockResolvedValueOnce({ data: { ...sampleMember, is_active: false } })
    await expect(setMemberStatus('selected-token', 'membership-1', false)).resolves.toMatchObject({ is_active: false })
    expect(mockedApi.patch).toHaveBeenCalledWith('/api/members/membership-1/status', { is_active: false }, {
      headers: { Authorization: 'Bearer selected-token' },
      signal: undefined,
    })
  })

  it('removes a membership through the supported soft-delete endpoint', async () => {
    mockedApi.delete.mockResolvedValueOnce({ status: 204 })
    await expect(removeMember('selected-token', 'membership-1')).resolves.toBeUndefined()
    expect(mockedApi.delete).toHaveBeenCalledWith('/api/members/membership-1', {
      headers: { Authorization: 'Bearer selected-token' },
      signal: undefined,
    })
  })
})