import api from '../../api/axios.js'
import type { StatusTone } from '../../components/ui/StatusBadge.js'
import {
  listCompanyRequests,
  type CompanyRequestItem,
  type CompanyRequestStatus,
  type ListCompanyRequestsParams,
  type PaginatedResponse,
  type RegistrationDocumentSummary,
} from '../platform/api.js'

export { listCompanyRequests }
export type {
  CompanyRequestItem,
  CompanyRequestStatus,
  ListCompanyRequestsParams,
  PaginatedResponse,
  RegistrationDocumentSummary,
}

/**
 * Map a backend registration request status string to a human label and StatusBadge tone.
 */
export function getCompanyRequestStatusMeta(status: CompanyRequestStatus | string): {
  label: string
  tone: StatusTone
} {
  switch (status) {
    case 'pending':
      return { label: 'Pending', tone: 'warning' }
    case 'approved':
      return { label: 'Approved', tone: 'info' }
    case 'activated':
      return { label: 'Activated', tone: 'success' }
    case 'rejected':
      return { label: 'Rejected', tone: 'danger' }
    default:
      return { label: status || 'Unknown', tone: 'neutral' }
  }
}

export const MIN_REGISTRATION_DOCUMENTS = 1
export const MAX_REGISTRATION_DOCUMENTS = 5
export const MAX_REGISTRATION_FILE_BYTES = 10 * 1024 * 1024
export const COMPANY_NAME_MAX_LENGTH = 255
export const OWNER_NAME_MAX_LENGTH = 255
export const PHONE_MAX_LENGTH = 50

export type SubmitCompanyRequestPayload = {
  companyName: string
  ownerName: string
  email: string
  phone: string
  documents: File[]
}

const BASIC_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * Check basic email structure for client-side usability hints before server validation.
 */
export function isValidEmailAddress(value: string): boolean {
  return BASIC_EMAIL_PATTERN.test(value.trim())
}

/**
 * Format byte sizes into concise human-readable file sizes (B, KB, MB).
 */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  if (bytes < 1024 * 1024) {
    const kb = Number((bytes / 1024).toFixed(1))
    return `${kb} KB`
  }
  const mb = Number((bytes / (1024 * 1024)).toFixed(2))
  return `${mb} MB`
}

function fileSignatureKey(file: File): string {
  return `${file.name}::${file.size}::${file.lastModified}`
}

/**
 * Validate a single candidate upload file against backend-documented PDF and size rules.
 * Client checks improve feedback speed only; the backend verifies %PDF- signatures.
 */
export function validateRegistrationFile(file: File): string | null {
  const normalizedName = file.name.trim().toLowerCase()
  if (!normalizedName.endsWith('.pdf')) {
    return `${file.name}: Only PDF (.pdf) files are allowed.`
  }

  const normalizedType = file.type.trim().toLowerCase()
  if (
    normalizedType !== '' &&
    normalizedType !== 'application/pdf' &&
    normalizedType !== 'application/x-pdf'
  ) {
    return `${file.name}: File type must be PDF (application/pdf).`
  }

  if (file.size <= 0) {
    return `${file.name}: Empty PDF files are not allowed.`
  }

  if (file.size > MAX_REGISTRATION_FILE_BYTES) {
    return `${file.name}: Exceeds the 10 MB per-file limit (${formatFileSize(file.size)}).`
  }

  return null
}

/**
 * Merge newly chosen files into the current document list while enforcing duplicates,
 * individual PDF constraints, and the 5-document ceiling.
 */
export function mergeRegistrationDocuments(
  existing: File[],
  incoming: FileList | File[],
): { files: File[]; errors: string[] } {
  const candidateList = Array.from(incoming)
  const errors: string[] = []
  const nextFiles = [...existing]
  const seenKeys = new Set(existing.map(fileSignatureKey))

  const validNewFiles: File[] = []
  for (const file of candidateList) {
    const key = fileSignatureKey(file)
    if (seenKeys.has(key)) {
      errors.push(`${file.name}: Already attached.`)
      continue
    }

    const fileError = validateRegistrationFile(file)
    if (fileError) {
      errors.push(fileError)
      continue
    }

    seenKeys.add(key)
    validNewFiles.push(file)
  }

  if (nextFiles.length + validNewFiles.length > MAX_REGISTRATION_DOCUMENTS) {
    const remainingSlots = Math.max(0, MAX_REGISTRATION_DOCUMENTS - nextFiles.length)
    errors.push(
      remainingSlots === 0
        ? `You can upload at most ${MAX_REGISTRATION_DOCUMENTS} PDF files. Remove a file before adding another.`
        : `You can upload at most ${MAX_REGISTRATION_DOCUMENTS} PDF files. ${remainingSlots} slot${remainingSlots === 1 ? '' : 's'} remaining.`,
    )
    return { files: nextFiles, errors }
  }

  nextFiles.push(...validNewFiles)
  return { files: nextFiles, errors }
}

/**
 * Submit a public company registration request with 1–5 proof PDFs as multipart/form-data.
 */
export async function submitCompanyRequest(
  payload: SubmitCompanyRequestPayload,
): Promise<CompanyRequestItem> {
  const formData = new FormData()
  formData.append('company_name', payload.companyName.trim())
  formData.append('owner_name', payload.ownerName.trim())
  formData.append('email', payload.email.trim())
  formData.append('phone', payload.phone.trim())

  for (const file of payload.documents) {
    formData.append('documents', file)
  }

  const { data } = await api.post<CompanyRequestItem>('/api/company-requests', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  })
  return data
}
