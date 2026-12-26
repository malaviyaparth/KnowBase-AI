import axios from 'axios'

export type ApiErrorKind =
  | 'network'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'payload_too_large'
  | 'validation'
  | 'rate_limit'
  | 'server'
  | 'unknown'

export type NormalizedApiError = {
  status: number | null
  kind: ApiErrorKind
  message: string
  detail?: string
}

function extractDetailMessage(data: unknown): string | undefined {
  if (!data || typeof data !== 'object') return undefined
  const rawDetail = (data as { detail?: unknown }).detail
  if (typeof rawDetail === 'string' && rawDetail.trim()) {
    return rawDetail.trim()
  }
  if (Array.isArray(rawDetail) && rawDetail.length > 0) {
    const messages = rawDetail
      .map((item) => (item && typeof item === 'object' ? (item as { msg?: unknown }).msg : undefined))
      .filter((msg): msg is string => typeof msg === 'string' && msg.trim().length > 0)
    if (messages.length > 0) {
      return messages.join(' ')
    }
  }
  return undefined
}

export function normalizeApiError(
  error: unknown,
  fallbackMessage = 'Something went wrong. Please try again.',
): NormalizedApiError {
  if (!axios.isAxiosError(error)) {
    return { status: null, kind: 'unknown', message: fallbackMessage }
  }

  if (!error.response) {
    return {
      status: null,
      kind: 'network',
      message: 'Unable to reach KnowBase AI. Check your connection and try again.',
    }
  }

  const status = error.response.status
  const detail = extractDetailMessage(error.response.data)

  if (status === 401) {
    return {
      status,
      kind: 'unauthorized',
      message: 'Your session has expired. Please sign in again.',
      detail,
    }
  }

  if (status === 403) {
    return {
      status,
      kind: 'forbidden',
      message: detail ?? 'You do not have permission to perform this action.',
      detail,
    }
  }

  if (status === 404) {
    return {
      status,
      kind: 'not_found',
      message: detail ?? 'The requested resource could not be found.',
      detail,
    }
  }

  if (status === 409) {
    return {
      status,
      kind: 'conflict',
      message: detail ?? 'This action conflicts with the current state.',
      detail,
    }
  }

  if (status === 413) {
    return {
      status,
      kind: 'payload_too_large',
      message: detail ?? 'Uploaded files exceed the maximum allowed size.',
      detail,
    }
  }

  if (status === 422) {
    return {
      status,
      kind: 'validation',
      message: detail ?? 'Please check the submitted information and try again.',
      detail,
    }
  }

  if (status === 429) {
    return {
      status,
      kind: 'rate_limit',
      message: 'Too many requests. Please wait a moment before trying again.',
      detail,
    }
  }

  if (status >= 500) {
    return {
      status,
      kind: 'server',
      message: 'KnowBase AI is temporarily unavailable. Please try again shortly.',
      detail,
    }
  }

  return {
    status,
    kind: 'unknown',
    message: detail ?? fallbackMessage,
    detail,
  }
}

export function isUnauthorizedError(error: unknown): boolean {
  return axios.isAxiosError(error) && error.response?.status === 401
}

export function isForbiddenError(error: unknown): boolean {
  return axios.isAxiosError(error) && error.response?.status === 403
}
