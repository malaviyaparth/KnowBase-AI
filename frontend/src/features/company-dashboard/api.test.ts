import { AxiosError, AxiosHeaders } from 'axios'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from '../../api/axios.js'
import { fetchCompanyDashboard } from './api.js'

vi.mock('../../api/axios.js', () => ({ default: { get: vi.fn() } }))

const mockedGet = vi.mocked(api.get)

function makeAxiosError(status: number): AxiosError {
  const headers = new AxiosHeaders()
  return new AxiosError(`HTTP ${status}`, AxiosError.ERR_BAD_REQUEST, undefined, undefined, {
    status,
    statusText: String(status),
    headers,
    config: { headers },
    data: { detail: `HTTP ${status}` },
  })
}

describe('company dashboard API', () => {
  beforeEach(() => vi.resetAllMocks())

  it('does not make organization API calls for Employees', async () => {
    const result = await fetchCompanyDashboard('employee-token', 'Employee', 'dept-employee')
    expect(result.metrics).toEqual({ departments: null, members: null, pendingInvitations: null })
    expect(mockedGet).not.toHaveBeenCalled()
  })

  it.each(['CompanyOwner', 'HR', 'Manager'] as const)(
    'requests only authorized aggregate endpoints for %s and uses their server-scoped totals',
    async (role) => {
      mockedGet.mockImplementation(async (url) => {
        if (url === '/api/departments') return { data: { total: role === 'Manager' ? 1 : 7 } }
        if (url === '/api/members') return { data: { total: role === 'CompanyOwner' ? 36 : 8 } }
        if (url === '/api/members/invitations') return { data: { total: role === 'CompanyOwner' ? 4 : 2 } }
        if (url === '/api/departments/dept-1') return { data: { name: 'Engineering' } }
        throw new Error(`Unexpected GET ${url}`)
      })

      const result = await fetchCompanyDashboard('company-token', role, 'dept-1')
      expect(result.metrics).toEqual({
        departments: role === 'Manager' ? 1 : 7,
        members: role === 'CompanyOwner' ? 36 : 8,
        pendingInvitations: role === 'CompanyOwner' ? 4 : 2,
      })
      expect(result.departmentName).toBe('Engineering')
      expect(mockedGet).toHaveBeenCalledTimes(4)
      expect(mockedGet).toHaveBeenCalledWith('/api/members/invitations', expect.objectContaining({
        headers: { Authorization: 'Bearer company-token' },
        params: { status: 'pending', page: 1, page_size: 1 },
      }))
    },
  )

  it('does not request member details or other organizations by ID', async () => {
    mockedGet.mockResolvedValue({ data: { total: 0 } })
    await fetchCompanyDashboard('manager-token', 'Manager', null)
    expect(mockedGet.mock.calls.map(([url]) => url)).toEqual([
      '/api/departments',
      '/api/members',
      '/api/members/invitations',
    ])
  })

  it('preserves available statistics when one permitted endpoint fails', async () => {
    mockedGet.mockImplementation(async (url) => {
      if (url === '/api/members') throw makeAxiosError(500)
      return { data: { total: 3 } }
    })

    const result = await fetchCompanyDashboard('hr-token', 'HR', null)
    expect(result.metrics).toEqual({ departments: 3, members: null, pendingInvitations: 3 })
    expect(result.partialErrorMessage).toMatch(/Some organization statistics/i)
  })

  it('classifies all-failed and unauthorized requests', async () => {
    mockedGet.mockRejectedValue(makeAxiosError(500))
    await expect(fetchCompanyDashboard('owner-token', 'CompanyOwner', null)).rejects.toMatchObject({ kind: 'failed' })

    mockedGet.mockRejectedValue(makeAxiosError(401))
    await expect(fetchCompanyDashboard('owner-token', 'CompanyOwner', null)).rejects.toMatchObject({ kind: 'unauthorized' })
  })
})
