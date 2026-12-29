import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from 'axios'
import { afterEach, expect, it, vi } from 'vitest'
import api from './axios.js'
import { setActiveSession, subscribeSession, type RestoredSession } from './session.js'

const adapter = api.defaults.adapter
const session: RestoredSession = {
  access_token: 'old', token_type: 'bearer', expires_in: 900,
  user: { id: '1', username: 'admin', email: 'a@example.com', full_name: 'Admin',
    role: 'Admin', organization_id: null, department_id: null },
  memberships: [], selected_organization_id: null,
}
const headers = { Authorization: 'Bearer old' }

function reply(config: InternalAxiosRequestConfig, data: unknown, status = 200) {
  const response = { config, data, status, statusText: String(status), headers: new AxiosHeaders() }
  if (status === 401) throw new AxiosError('Unauthorized', '401', config, undefined, response)
  return response
}

afterEach(() => {
  api.defaults.adapter = adapter
  setActiveSession(null)
  subscribeSession(undefined)
})

it('shares refresh for concurrent bearer failures and retries each once', async () => {
  setActiveSession(session)
  let rotations = 0
  api.defaults.adapter = async config => {
    if (config.url === '/api/auth/refresh') {
      rotations++
      expect(config.withCredentials).toBe(true)
      return reply(config, { ...session, access_token: 'new' })
    }
    return reply(config, 'ok', config.headers.Authorization === 'Bearer new' ? 200 : 401)
  }
  const responses = await Promise.all([1, 2, 3].map(() => api.get('/api/auth/me', { headers })))
  expect(rotations).toBe(1)
  expect(responses.map(r => r.data)).toEqual(['ok', 'ok', 'ok'])
})

it.each(['offline', 'invalid', 'retry rejected', 'different user'])('handles %s without looping', async mode => {
  setActiveSession(session)
  const changed = vi.fn()
  subscribeSession(changed)
  const requests: string[] = []
  api.defaults.adapter = async config => {
    requests.push(config.url!)
    if (config.url === '/api/auth/refresh') {
      if (mode === 'offline') throw new AxiosError('Offline')
      if (mode === 'different user') return reply(config, { ...session, user: { id: '2' } })
      if (mode === 'retry rejected') return reply(config, { ...session, access_token: 'new' })
    }
    return reply(config, {}, 401)
  }
  await expect(api.post('/api/members', {}, { headers })).rejects.toBeDefined()
  expect(requests).toEqual(['/api/members', '/api/auth/refresh', ...(mode === 'retry rejected' ? ['/api/members'] : [])])
  if (mode === 'offline') expect(changed).not.toHaveBeenCalled()
  else if (mode !== 'different user') expect(changed).toHaveBeenCalledWith(null)
})
