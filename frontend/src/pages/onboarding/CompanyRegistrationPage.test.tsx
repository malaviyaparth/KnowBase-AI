import { MemoryRouter } from 'react-router-dom'
import { AxiosError, AxiosHeaders } from 'axios'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from '../../api/axios.js'
import {
  MAX_REGISTRATION_FILE_BYTES,
  formatFileSize,
  mergeRegistrationDocuments,
  validateRegistrationFile,
} from '../../features/company-requests/api.js'
import CompanyRegistrationPage from './CompanyRegistrationPage.js'

function makePdfFile(name: string, size = 1024, type = 'application/pdf'): File {
  const content = new Uint8Array(Math.min(size, 64))
  const file = new File([content], name, { type })
  if (size !== content.byteLength) {
    Object.defineProperty(file, 'size', { value: size })
  }
  return file
}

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

function renderRegistrationPage() {
  return render(
    <MemoryRouter initialEntries={['/company-registration']}>
      <CompanyRegistrationPage />
    </MemoryRouter>,
  )
}

async function fillRequiredTextFields(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/Company name/i), 'Acme Knowledge Ltd')
  await user.type(screen.getByLabelText(/Owner full name/i), 'Priya Nair')
  await user.type(screen.getByLabelText(/Work email/i), 'Priya@Acme.com')
  await user.type(screen.getByLabelText(/Phone number/i), '+1 (415) 555-0199')
}

describe('CompanyRegistrationPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('validates helper file checks and byte formatting accurately', () => {
    expect(formatFileSize(512)).toBe('512 B')
    expect(formatFileSize(1536)).toBe('1.5 KB')
    expect(formatFileSize(MAX_REGISTRATION_FILE_BYTES)).toBe('10 MB')

    const nonPdf = new File(['hello'], 'notes.txt', { type: 'text/plain' })
    expect(validateRegistrationFile(nonPdf)).toMatch(/Only PDF \(\.pdf\) files are allowed/i)

    const emptyPdf = makePdfFile('empty.pdf', 0)
    expect(validateRegistrationFile(emptyPdf)).toMatch(/Empty PDF files are not allowed/i)

    const oversizedPdf = makePdfFile('huge.pdf', MAX_REGISTRATION_FILE_BYTES + 1)
    expect(validateRegistrationFile(oversizedPdf)).toMatch(/Exceeds the 10 MB per-file limit/i)

    const existing = [
      makePdfFile('one.pdf'),
      makePdfFile('two.pdf'),
      makePdfFile('three.pdf'),
      makePdfFile('four.pdf'),
    ]
    const merged = mergeRegistrationDocuments(existing, [
      makePdfFile('five.pdf'),
      makePdfFile('six.pdf'),
    ])
    expect(merged.files).toHaveLength(4)
    expect(merged.errors[0]).toMatch(/at most 5 PDF files/i)
  })

  it('validates required inputs and documents on submit and focuses the first invalid control', async () => {
    const user = userEvent.setup()
    const postSpy = vi.spyOn(api, 'post')
    renderRegistrationPage()

    expect(document.title).toBe('Register your company · KnowBase AI')

    await user.click(screen.getByRole('button', { name: 'Submit registration request' }))

    expect(postSpy).not.toHaveBeenCalled()
    expect(screen.getByText('Company name is required.')).toBeInTheDocument()
    expect(screen.getByText('Owner full name is required.')).toBeInTheDocument()
    expect(screen.getByText('Owner email address is required.')).toBeInTheDocument()
    expect(screen.getByText('Phone number is required.')).toBeInTheDocument()
    expect(
      screen.getByText('Attach at least 1 PDF document (up to 5 PDF files, max 10 MB each).'),
    ).toBeInTheDocument()
    expect(screen.getByLabelText(/Company name/i)).toHaveFocus()

    await user.type(screen.getByLabelText(/Company name/i), 'Acme Co')
    expect(screen.queryByText('Company name is required.')).not.toBeInTheDocument()
  })

  it('allows adding/removing PDFs and rejects invalid extensions, oversized files, and >5 documents', async () => {
    const user = userEvent.setup({ applyAccept: false })
    renderRegistrationPage()

    const fileInput = screen.getByLabelText(/Choose PDF files/i)

    const badFile = new File(['bad'], 'readme.txt', { type: 'text/plain' })
    await user.upload(fileInput, badFile)
    expect(screen.getByText(/readme\.txt: Only PDF \(\.pdf\) files are allowed\./i)).toBeInTheDocument()

    const bigFile = makePdfFile('giant.pdf', MAX_REGISTRATION_FILE_BYTES + 10)
    await user.upload(fileInput, bigFile)
    expect(screen.getByText(/giant\.pdf: Exceeds the 10 MB per-file limit/i)).toBeInTheDocument()

    const doc1 = makePdfFile('certificate.pdf', 2048)
    const doc2 = makePdfFile('tax-id.pdf', 4096)
    await user.upload(fileInput, [doc1, doc2])

    expect(screen.getByText('certificate.pdf')).toBeInTheDocument()
    expect(screen.getByText('tax-id.pdf')).toBeInTheDocument()
    expect(screen.getByText(/2 of 5 selected/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Remove certificate.pdf' }))
    expect(screen.queryByText('certificate.pdf')).not.toBeInTheDocument()
    expect(screen.getByText('tax-id.pdf')).toBeInTheDocument()
    expect(screen.getByText(/1 of 5 selected/i)).toBeInTheDocument()

    const dropzone = screen.getByText(/or drag and drop PDF documents here/i).closest('div')!
    const extraFiles = [
      makePdfFile('a.pdf'),
      makePdfFile('b.pdf'),
      makePdfFile('c.pdf'),
      makePdfFile('d.pdf'),
      makePdfFile('e.pdf'),
    ]
    fireEvent.drop(dropzone, { dataTransfer: { files: extraFiles } })
    expect(screen.getByText(/at most 5 PDF files/i)).toBeInTheDocument()
    expect(screen.getByText(/1 of 5 selected/i)).toBeInTheDocument()
  })

  it('submits multipart FormData, prevents double submit, and shows pending confirmation without claiming activation', async () => {
    const user = userEvent.setup()
    let resolveSubmit!: (value: { data: unknown }) => void
    const pendingPromise = new Promise<{ data: unknown }>((resolve) => {
      resolveSubmit = resolve
    })
    const postSpy = vi.spyOn(api, 'post').mockReturnValue(pendingPromise as never)

    renderRegistrationPage()
    await fillRequiredTextFields(user)

    const pdfA = makePdfFile('incorporation.pdf', 2048)
    const pdfB = makePdfFile('license.pdf', 3072)
    await user.upload(screen.getByLabelText(/Choose PDF files/i), [pdfA, pdfB])

    const submitButton = screen.getByRole('button', { name: 'Submit registration request' })
    await user.click(submitButton)

    expect(postSpy).toHaveBeenCalledTimes(1)
    const [url, body, config] = postSpy.mock.calls[0]
    expect(url).toBe('/api/company-requests')
    expect(config?.headers).toEqual({ 'Content-Type': 'multipart/form-data' })
    expect(body).toBeInstanceOf(FormData)

    const sentFormData = body as FormData
    expect(sentFormData.get('company_name')).toBe('Acme Knowledge Ltd')
    expect(sentFormData.get('owner_name')).toBe('Priya Nair')
    expect(sentFormData.get('email')).toBe('Priya@Acme.com')
    expect(sentFormData.get('phone')).toBe('+1 (415) 555-0199')
    expect(sentFormData.getAll('documents')).toEqual([pdfA, pdfB])

    const pendingButton = screen.getByRole('button', { name: /Submitting request…/i })
    expect(pendingButton).toBeDisabled()
    await user.click(pendingButton)
    expect(postSpy).toHaveBeenCalledTimes(1)

    resolveSubmit({
      data: {
        id: 'req-1',
        company_name: 'Acme Knowledge Ltd',
        owner_name: 'Priya Nair',
        email: 'priya@acme.com',
        phone: '+1 (415) 555-0199',
        status: 'pending',
        rejection_reason: null,
        reviewed_by: null,
        reviewed_at: null,
        organization_id: null,
        created_at: '2026-12-27T00:00:00Z',
        updated_at: '2026-12-27T00:00:00Z',
        documents: [
          {
            id: 'doc-1',
            original_name: 'incorporation.pdf',
            size_bytes: 2048,
            created_at: '2026-12-27T00:00:00Z',
          },
          {
            id: 'doc-2',
            original_name: 'license.pdf',
            size_bytes: 3072,
            created_at: '2026-12-27T00:00:00Z',
          },
        ],
      },
    })

    expect(
      await screen.findByRole('heading', { name: 'Registration request submitted' }),
    ).toBeInTheDocument()
    expect(document.title).toBe('Request submitted · KnowBase AI')
    expect(screen.getAllByText('Pending review').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText(/organization workspace is not active yet/i)).toBeInTheDocument()
    expect(screen.getByText(/incorporation\.pdf/)).toBeInTheDocument()
    expect(screen.getByText(/license\.pdf/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Submit another request' }))
    expect(screen.getByRole('heading', { name: 'Register your company' })).toBeInTheDocument()
    expect(screen.getByLabelText(/Company name/i)).toHaveValue('')
  })

  it.each([
    {
      label: '409 duplicate company or platform account conflict',
      error: makeAxiosError(409, 'An open registration request already exists for this company'),
      expectedText: 'An open registration request already exists for this company',
    },
    {
      label: '413 payload too large',
      error: makeAxiosError(413, 'Each PDF file must not exceed 10 MB'),
      expectedText: 'Each PDF file must not exceed 10 MB',
    },
    {
      label: '422 invalid PDF signature',
      error: makeAxiosError(422, 'Invalid PDF file signature'),
      expectedText: 'Invalid PDF file signature',
    },
    {
      label: '429 rate limit exceeded',
      error: makeAxiosError(429, 'Too many company registration requests'),
      expectedText: 'Too many company registration requests',
    },
    {
      label: '500 server failure',
      error: makeAxiosError(500),
      expectedText: 'KnowBase AI is temporarily unavailable. Please try again shortly.',
    },
    {
      label: 'network outage',
      error: new AxiosError('Network Error'),
      expectedText: 'Unable to reach KnowBase AI. Check your connection and try again.',
    },
  ])('preserves entered fields and uploaded files on $label', async ({ error, expectedText }) => {
    const user = userEvent.setup()
    vi.spyOn(api, 'post').mockRejectedValueOnce(error)

    renderRegistrationPage()
    await fillRequiredTextFields(user)
    const pdf = makePdfFile('proof.pdf', 1024)
    await user.upload(screen.getByLabelText(/Choose PDF files/i), pdf)

    await user.click(screen.getByRole('button', { name: 'Submit registration request' }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(expectedText)
    })

    expect(screen.getByLabelText(/Company name/i)).toHaveValue('Acme Knowledge Ltd')
    expect(screen.getByLabelText(/Owner full name/i)).toHaveValue('Priya Nair')
    expect(screen.getByLabelText(/Work email/i)).toHaveValue('Priya@Acme.com')
    expect(screen.getByLabelText(/Phone number/i)).toHaveValue('+1 (415) 555-0199')
    expect(screen.getByText('proof.pdf')).toBeInTheDocument()
  })
})
