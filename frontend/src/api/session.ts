import axios, { CanceledError, type InternalAxiosRequestConfig } from 'axios'
import type { LoginResponse } from './auth.js'
import api from './axios.js'

export type RestoredSession = LoginResponse & { selected_organization_id: string | null }
type SessionRequest = InternalAxiosRequestConfig & { generation?: number, retried?: boolean }

let active: RestoredSession | null = null
let generation = 0
let pending: Promise<RestoredSession | null> | undefined
let listener: ((session: RestoredSession | null) => void) | undefined
const channel = typeof window.BroadcastChannel === 'function'
  ? new window.BroadcastChannel('knowbase-session') : null

// Serialize cookie changes across tabs. Only a change notification crosses tabs.
export function withCookieLock<T>(operation: () => Promise<T>): Promise<T> {
  return navigator.locks ? navigator.locks.request('knowbase-session', operation) : operation()
}

export function setActiveSession(session: RestoredSession | null, announce = false) {
  generation++
  active = session
  if (announce) channel?.postMessage('changed')
}

export function subscribeSession(callback: typeof listener) {
  listener = callback
  if (channel) channel.onmessage = () => window.location.reload()
  return () => {
    listener = undefined
    if (channel) channel.onmessage = null
  }
}

export function refreshSession(): Promise<RestoredSession | null> {
  if (!pending) {
    pending = withCookieLock(async () => {
      try {
        const response = await api.post<RestoredSession>('/api/auth/refresh', null, { timeout: 15000 })
        return response.data
      } catch (error) {
        if (axios.isAxiosError(error) && error.response?.status === 401) return null
        throw error
      }
    }).finally(() => { pending = undefined })
  }
  return pending
}

export async function logout() {
  await withCookieLock(() => api.post('/api/auth/logout', null, { timeout: 15000 }))
  setActiveSession(null, true)
}

api.interceptors.request.use((config: SessionRequest) => {
  if (active && config.headers.Authorization === 'Bearer ' + active.access_token) {
    config.generation ??= generation
  }
  return config
}, undefined, { synchronous: true })

api.interceptors.response.use(undefined, async (error: unknown) => {
  if (!axios.isAxiosError(error) || error.response?.status !== 401) throw error
  const config = error.config as SessionRequest | undefined
  if (!config?.headers.Authorization || /^\/api\/auth\/(login|logout|logout-all|refresh)$/.test(config.url ?? '')) {
    throw error
  }
  if (!active || config.generation !== generation) throw new CanceledError('Session changed')
  if (config.retried) {
    setActiveSession(null)
    listener?.(null)
    throw error
  }

  // A delayed 401 may arrive after another request already refreshed this token.
  if (config.headers.Authorization === 'Bearer ' + active.access_token) {
    const restored = await refreshSession()
    if (config.generation !== generation) throw new CanceledError('Session changed')
    if (!restored) {
      setActiveSession(null)
      listener?.(null)
      throw error
    }
    if (restored.user.id !== active.user.id ||
        restored.selected_organization_id !== active.selected_organization_id) {
      // Never replay an operation under another account or organization.
      setActiveSession(restored)
      listener?.(restored)
      throw new CanceledError('Session changed')
    }
    if (active !== restored) {
      active = restored
      listener?.(restored)
    }
  }
  config.retried = true
  config.headers.Authorization = 'Bearer ' + active.access_token
  return api.request(config)
})
