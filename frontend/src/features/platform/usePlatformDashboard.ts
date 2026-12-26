import { useEffect, useState } from 'react'
import { DashboardAccessError } from './api.js'

type DashboardErrorState = {
  kind: 'forbidden' | 'failed'
  message: string
} | null

export function usePlatformDashboard<T>(
  loader: (accessToken: string, signal: AbortSignal) => Promise<T>,
  accessToken: string,
  onSessionExpired: () => void,
  fallbackErrorMessage: string,
) {
  const [data, setData] = useState<T | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [error, setError] = useState<DashboardErrorState>(null)
  const [refreshCount, setRefreshCount] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    let active = true

    loader(accessToken, controller.signal)
      .then((result) => {
        if (!active) return
        setData(result)
        setError(null)
      })
      .catch((err: unknown) => {
        if (!active || controller.signal.aborted) return
        if (err instanceof DashboardAccessError) {
          if (err.kind === 'unauthorized') {
            onSessionExpired()
            return
          }
          setError({
            kind: err.kind === 'forbidden' ? 'forbidden' : 'failed',
            message: err.message,
          })
          return
        }
        setError({
          kind: 'failed',
          message: fallbackErrorMessage,
        })
      })
      .finally(() => {
        if (!active) return
        setIsLoading(false)
        setIsRefreshing(false)
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [accessToken, fallbackErrorMessage, loader, onSessionExpired, refreshCount])

  const handleRefresh = () => {
    if (isLoading || isRefreshing) return
    if (data) {
      setIsRefreshing(true)
    } else {
      setIsLoading(true)
    }
    setError(null)
    setRefreshCount((count) => count + 1)
  }

  return {
    data,
    isLoading,
    isRefreshing,
    error,
    handleRefresh,
  }
}
