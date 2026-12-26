import axios from 'axios'

export const USERNAME_PATTERN = /^[A-Za-z0-9._-]{3,50}$/

export const PASSWORD_POLICY =
  'Use at least 8 characters with an uppercase letter, a lowercase letter, a number, and a special character. Passwords may not exceed 72 UTF-8 bytes.'

export function isStrongPassword(password: string): boolean {
  return (
    new TextEncoder().encode(password).length <= 72 &&
    [...password].length >= 8 &&
    /[A-Z]/.test(password) &&
    /[a-z]/.test(password) &&
    /[0-9]/.test(password) &&
    /[^A-Za-z0-9]/.test(password)
  )
}

export function getApiDetail(error: unknown): string | undefined {
  if (!axios.isAxiosError(error)) return undefined
  const detail = (error.response?.data as { detail?: unknown } | undefined)?.detail
  return typeof detail === 'string' ? detail : undefined
}
