import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, FileText, LoaderCircle, Trash2, Upload } from 'lucide-react'
import { normalizeApiError } from '../../api/errors.js'
import { ErrorNotice } from '../../components/ui/StateNotice.js'
import { StatusBadge } from '../../components/ui/StatusBadge.js'
import {
  COMPANY_NAME_MAX_LENGTH,
  MAX_REGISTRATION_DOCUMENTS,
  OWNER_NAME_MAX_LENGTH,
  PHONE_MAX_LENGTH,
  type CompanyRequestItem,
  formatFileSize,
  isValidEmailAddress,
  mergeRegistrationDocuments,
  submitCompanyRequest,
} from '../../features/company-requests/api.js'
import { PublicLayout } from '../../layouts/PublicLayout.js'
import './CompanyRegistrationPage.css'

type TextFieldName = 'companyName' | 'ownerName' | 'email' | 'phone'

type FormValues = Record<TextFieldName, string>
type FieldErrors = Partial<Record<TextFieldName, string>>
type DirtyFields = Partial<Record<TextFieldName, boolean>>

const INITIAL_VALUES: FormValues = {
  companyName: '',
  ownerName: '',
  email: '',
  phone: '',
}

function validateTextField(name: TextFieldName, rawValue: string): string | undefined {
  const value = rawValue.trim()

  if (name === 'companyName') {
    if (!value) return 'Company name is required.'
    if (value.length > COMPANY_NAME_MAX_LENGTH) {
      return `Company name must be at most ${COMPANY_NAME_MAX_LENGTH} characters.`
    }
    return undefined
  }

  if (name === 'ownerName') {
    if (!value) return 'Owner full name is required.'
    if (value.length > OWNER_NAME_MAX_LENGTH) {
      return `Owner name must be at most ${OWNER_NAME_MAX_LENGTH} characters.`
    }
    return undefined
  }

  if (name === 'email') {
    if (!value) return 'Owner email address is required.'
    if (!isValidEmailAddress(value)) return 'Enter a valid email address.'
    return undefined
  }

  if (!value) return 'Phone number is required.'
  if (value.length > PHONE_MAX_LENGTH) {
    return `Phone number must be at most ${PHONE_MAX_LENGTH} characters.`
  }
  return undefined
}

function validateAllFields(values: FormValues): FieldErrors {
  const errors: FieldErrors = {}
  const fieldNames: TextFieldName[] = ['companyName', 'ownerName', 'email', 'phone']
  for (const fieldName of fieldNames) {
    const error = validateTextField(fieldName, values[fieldName])
    if (error) {
      errors[fieldName] = error
    }
  }
  return errors
}

function validateDocumentSelection(files: File[]): string | undefined {
  if (files.length === 0) {
    return 'Attach at least 1 PDF document (up to 5 PDF files, max 10 MB each).'
  }
  if (files.length > MAX_REGISTRATION_DOCUMENTS) {
    return `You can upload at most ${MAX_REGISTRATION_DOCUMENTS} PDF files.`
  }
  return undefined
}

export default function CompanyRegistrationPage() {
  const [values, setValues] = useState<FormValues>(INITIAL_VALUES)
  const [dirtyFields, setDirtyFields] = useState<DirtyFields>({})
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [documents, setDocuments] = useState<File[]>([])
  const [documentError, setDocumentError] = useState<string | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isDragOver, setIsDragOver] = useState(false)
  const [submittedRequest, setSubmittedRequest] = useState<CompanyRequestItem | null>(null)

  const companyNameRef = useRef<HTMLInputElement>(null)
  const ownerNameRef = useRef<HTMLInputElement>(null)
  const emailRef = useRef<HTMLInputElement>(null)
  const phoneRef = useRef<HTMLInputElement>(null)
  const documentsInputRef = useRef<HTMLInputElement>(null)
  const successHeadingRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    document.title = submittedRequest
      ? 'Request submitted · KnowBase AI'
      : 'Register your company · KnowBase AI'
  }, [submittedRequest])

  useEffect(() => {
    if (submittedRequest) {
      successHeadingRef.current?.focus()
    }
  }, [submittedRequest])

  const handleFieldChange = (name: TextFieldName, nextValue: string) => {
    setValues((prev) => ({ ...prev, [name]: nextValue }))
    setDirtyFields((prev) => (prev[name] ? prev : { ...prev, [name]: true }))
    setSubmitError(null)
    if (fieldErrors[name] && !validateTextField(name, nextValue)) {
      setFieldErrors((prev) => ({ ...prev, [name]: undefined }))
    }
  }

  const handleFieldBlur = (name: TextFieldName) => {
    if (!dirtyFields[name] && !fieldErrors[name]) return
    const nextError = validateTextField(name, values[name])
    setFieldErrors((prev) => ({ ...prev, [name]: nextError }))
  }

  const addIncomingDocuments = (incoming: FileList | File[]) => {
    if (incoming.length === 0) return
    const { files: nextFiles, errors } = mergeRegistrationDocuments(documents, incoming)
    setDocuments(nextFiles)
    setSubmitError(null)
    if (errors.length > 0) {
      setDocumentError(errors.join(' '))
    } else {
      setDocumentError(null)
    }
  }

  const handleDocumentsChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = event.currentTarget.files
    if (fileList && fileList.length > 0) {
      addIncomingDocuments(fileList)
    }
    event.currentTarget.value = ''
  }

  const handleRemoveDocument = (indexToRemove: number) => {
    setDocuments((prev) => prev.filter((_, idx) => idx !== indexToRemove))
    setDocumentError(null)
    setSubmitError(null)
  }

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsDragOver(false)
    if (isSubmitting) return
    if (event.dataTransfer.files && event.dataTransfer.files.length > 0) {
      addIncomingDocuments(event.dataTransfer.files)
    }
  }

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    if (!isSubmitting && !isDragOver) {
      setIsDragOver(true)
    }
  }

  const handleDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setIsDragOver(false)
    }
  }

  const focusFirstInvalidControl = (errors: FieldErrors, nextDocumentError: string | null) => {
    if (errors.companyName) {
      companyNameRef.current?.focus()
      return
    }
    if (errors.ownerName) {
      ownerNameRef.current?.focus()
      return
    }
    if (errors.email) {
      emailRef.current?.focus()
      return
    }
    if (errors.phone) {
      phoneRef.current?.focus()
      return
    }
    if (nextDocumentError) {
      documentsInputRef.current?.focus()
    }
  }

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSubmitError(null)

    const nextFieldErrors = validateAllFields(values)
    const nextDocumentError = validateDocumentSelection(documents) ?? null
    setFieldErrors(nextFieldErrors)
    setDocumentError(nextDocumentError)

    if (Object.keys(nextFieldErrors).length > 0 || nextDocumentError) {
      focusFirstInvalidControl(nextFieldErrors, nextDocumentError)
      return
    }

    setIsSubmitting(true)
    try {
      const response = await submitCompanyRequest({
        companyName: values.companyName,
        ownerName: values.ownerName,
        email: values.email,
        phone: values.phone,
        documents,
      })
      setSubmittedRequest(response)
    } catch (error) {
      const normalized = normalizeApiError(
        error,
        'Unable to submit your company registration request. Please try again.',
      )
      setSubmitError(normalized.detail ?? normalized.message)
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleResetForm = () => {
    setValues(INITIAL_VALUES)
    setDirtyFields({})
    setFieldErrors({})
    setDocuments([])
    setDocumentError(null)
    setSubmitError(null)
    setSubmittedRequest(null)
  }

  const headerAction = (
    <Link className="kb-btn kb-btn-ghost kb-btn-sm" to="/">
      Back to sign in
    </Link>
  )

  if (submittedRequest) {
    return (
      <PublicLayout headerAction={headerAction} width="medium">
        <section className="kb-reg-success" aria-labelledby="registration-success-heading">
          <div className="kb-reg-success-top">
            <span className="kb-reg-success-icon" aria-hidden="true">
              <CheckCircle2 size={22} />
            </span>
            <StatusBadge tone="warning" label="Pending review" />
          </div>

          <div className="kb-reg-header">
            <h1 id="registration-success-heading" ref={successHeadingRef} tabIndex={-1}>
              Registration request submitted
            </h1>
            <p>
              Thank you, {submittedRequest.owner_name}. Your request for{' '}
              <strong>{submittedRequest.company_name}</strong> is now queued for platform
              administrator review.
            </p>
          </div>

          <div className="kb-notice kb-notice-success" role="status">
            <div className="kb-notice-main">
              <CheckCircle2 size={17} aria-hidden="true" />
              <span>
                Your organization workspace is not active yet. Once an administrator approves
                this request, a one-time activation link will be sent to{' '}
                <strong>{submittedRequest.email}</strong> to set up the owner account.
              </span>
            </div>
          </div>

          <dl className="kb-reg-summary">
            <div className="kb-reg-summary-row">
              <dt>Company name</dt>
              <dd>{submittedRequest.company_name}</dd>
            </div>
            <div className="kb-reg-summary-row">
              <dt>Owner / contact</dt>
              <dd>{submittedRequest.owner_name}</dd>
            </div>
            <div className="kb-reg-summary-row">
              <dt>Activation email</dt>
              <dd>{submittedRequest.email}</dd>
            </div>
            <div className="kb-reg-summary-row">
              <dt>Phone</dt>
              <dd>{submittedRequest.phone || '—'}</dd>
            </div>
            <div className="kb-reg-summary-row">
              <dt>Status</dt>
              <dd>Pending review</dd>
            </div>
            <div className="kb-reg-summary-row kb-reg-summary-docs">
              <dt>Uploaded documents ({submittedRequest.documents.length})</dt>
              <dd>
                <ul className="kb-reg-summary-doc-list">
                  {submittedRequest.documents.map((doc) => (
                    <li key={doc.id}>
                      <span>{doc.original_name}</span>
                      <span className="kb-reg-doc-size">{formatFileSize(doc.size_bytes)}</span>
                    </li>
                  ))}
                </ul>
              </dd>
            </div>
          </dl>

          <div className="kb-reg-success-actions">
            <Link className="kb-btn kb-btn-primary" to="/">
              Return to sign in
            </Link>
            <button className="kb-btn kb-btn-secondary" type="button" onClick={handleResetForm}>
              Submit another request
            </button>
          </div>
        </section>
      </PublicLayout>
    )
  }

  const companyDescribedBy = fieldErrors.companyName ? 'company-name-error' : undefined
  const ownerDescribedBy = fieldErrors.ownerName ? 'owner-name-error' : undefined
  const emailDescribedBy = fieldErrors.email
    ? 'owner-email-hint owner-email-error'
    : 'owner-email-hint'
  const phoneDescribedBy = fieldErrors.phone
    ? 'owner-phone-hint owner-phone-error'
    : 'owner-phone-hint'
  const documentsDescribedBy = documentError
    ? 'documents-hint documents-error'
    : 'documents-hint'

  return (
    <PublicLayout headerAction={headerAction} width="medium">
      <div className="kb-reg-header">
        <p className="kb-page-eyebrow">Company onboarding</p>
        <h1 id="company-registration-heading">Register your company</h1>
        <p>
          Submit your organization details and verification PDFs. Platform administrators review
          each request before issuing a one-time owner activation link.
        </p>
      </div>

      <form className="kb-reg-form" onSubmit={handleSubmit} noValidate aria-labelledby="company-registration-heading">
        {submitError && (
          <ErrorNotice
            message={submitError}
            tone="danger"
            onDismiss={() => setSubmitError(null)}
          />
        )}

        <fieldset className="kb-reg-fieldset">
          <legend className="kb-reg-legend">Company and contact details</legend>

          <div className="kb-reg-field">
            <label className="kb-reg-label" htmlFor="company-name">
              Company name <span className="kb-reg-required" aria-hidden="true">*</span>
            </label>
            <input
              ref={companyNameRef}
              id="company-name"
              name="company_name"
              type="text"
              className="kb-reg-input"
              autoComplete="organization"
              maxLength={COMPANY_NAME_MAX_LENGTH}
              value={values.companyName}
              onChange={(event) => handleFieldChange('companyName', event.target.value)}
              onBlur={() => handleFieldBlur('companyName')}
              aria-invalid={Boolean(fieldErrors.companyName)}
              aria-describedby={companyDescribedBy}
              disabled={isSubmitting}
              required
            />
            {fieldErrors.companyName && (
              <p className="kb-reg-error" id="company-name-error" role="alert">
                {fieldErrors.companyName}
              </p>
            )}
          </div>

          <div className="kb-reg-field">
            <label className="kb-reg-label" htmlFor="owner-name">
              Owner full name <span className="kb-reg-required" aria-hidden="true">*</span>
            </label>
            <input
              ref={ownerNameRef}
              id="owner-name"
              name="owner_name"
              type="text"
              className="kb-reg-input"
              autoComplete="name"
              maxLength={OWNER_NAME_MAX_LENGTH}
              value={values.ownerName}
              onChange={(event) => handleFieldChange('ownerName', event.target.value)}
              onBlur={() => handleFieldBlur('ownerName')}
              aria-invalid={Boolean(fieldErrors.ownerName)}
              aria-describedby={ownerDescribedBy}
              disabled={isSubmitting}
              required
            />
            {fieldErrors.ownerName && (
              <p className="kb-reg-error" id="owner-name-error" role="alert">
                {fieldErrors.ownerName}
              </p>
            )}
          </div>

          <div className="kb-reg-grid">
            <div className="kb-reg-field">
              <label className="kb-reg-label" htmlFor="owner-email">
                Work email <span className="kb-reg-required" aria-hidden="true">*</span>
              </label>
              <span className="kb-reg-hint" id="owner-email-hint">
                Your owner activation link will be sent here if approved.
              </span>
              <input
                ref={emailRef}
                id="owner-email"
                name="email"
                type="email"
                className="kb-reg-input"
                autoComplete="email"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={values.email}
                onChange={(event) => handleFieldChange('email', event.target.value)}
                onBlur={() => handleFieldBlur('email')}
                aria-invalid={Boolean(fieldErrors.email)}
                aria-describedby={emailDescribedBy}
                disabled={isSubmitting}
                required
              />
              {fieldErrors.email && (
                <p className="kb-reg-error" id="owner-email-error" role="alert">
                  {fieldErrors.email}
                </p>
              )}
            </div>

            <div className="kb-reg-field">
              <label className="kb-reg-label" htmlFor="owner-phone">
                Phone number <span className="kb-reg-required" aria-hidden="true">*</span>
              </label>
              <span className="kb-reg-hint" id="owner-phone-hint">
                Up to 50 characters, including country code if needed.
              </span>
              <input
                ref={phoneRef}
                id="owner-phone"
                name="phone"
                type="tel"
                className="kb-reg-input"
                autoComplete="tel"
                maxLength={PHONE_MAX_LENGTH}
                value={values.phone}
                onChange={(event) => handleFieldChange('phone', event.target.value)}
                onBlur={() => handleFieldBlur('phone')}
                aria-invalid={Boolean(fieldErrors.phone)}
                aria-describedby={phoneDescribedBy}
                disabled={isSubmitting}
                required
              />
              {fieldErrors.phone && (
                <p className="kb-reg-error" id="owner-phone-error" role="alert">
                  {fieldErrors.phone}
                </p>
              )}
            </div>
          </div>
        </fieldset>

        <fieldset className="kb-reg-fieldset">
          <legend className="kb-reg-legend">
            Supporting documents (PDF) <span className="kb-reg-required" aria-hidden="true">*</span>
          </legend>

          <p className="kb-reg-hint" id="documents-hint">
            Attach 1 to 5 PDF files, up to 10 MB (10 MiB) per file. All uploaded files are
            verified server-side when submitted.
          </p>

          <div
            className={`kb-reg-dropzone ${isDragOver ? 'is-drag-over' : ''} ${documentError ? 'is-invalid' : ''}`}
            onDrop={handleDrop}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
          >
            <input
              ref={documentsInputRef}
              id="company-documents"
              name="documents"
              type="file"
              accept=".pdf,application/pdf"
              multiple
              className="kb-sr-only"
              onChange={handleDocumentsChange}
              aria-describedby={documentsDescribedBy}
              aria-invalid={Boolean(documentError)}
              disabled={isSubmitting}
            />
            <label className="kb-btn kb-btn-secondary kb-reg-upload-trigger" htmlFor="company-documents">
              <Upload size={16} aria-hidden="true" />
              <span>Choose PDF files</span>
            </label>
            <p className="kb-reg-dropzone-copy">
              or drag and drop PDF documents here ({documents.length} of {MAX_REGISTRATION_DOCUMENTS}{' '}
              selected)
            </p>
          </div>

          {documentError && (
            <p className="kb-reg-error" id="documents-error" role="alert">
              {documentError}
            </p>
          )}

          {documents.length > 0 && (
            <ul className="kb-reg-file-list" aria-label="Selected PDF documents">
              {documents.map((file, index) => (
                <li
                  key={`${file.name}-${file.size}-${file.lastModified}`}
                  className="kb-reg-file-item"
                >
                  <div className="kb-reg-file-meta">
                    <FileText size={16} aria-hidden="true" />
                    <span className="kb-reg-file-name">{file.name}</span>
                    <span className="kb-reg-doc-size">{formatFileSize(file.size)}</span>
                  </div>
                  <button
                    type="button"
                    className="kb-btn kb-btn-ghost kb-btn-sm kb-reg-remove-btn"
                    onClick={() => handleRemoveDocument(index)}
                    aria-label={`Remove ${file.name}`}
                    disabled={isSubmitting}
                  >
                    <Trash2 size={15} aria-hidden="true" />
                    <span>Remove</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </fieldset>

        <div className="kb-reg-actions">
          <button className="kb-btn kb-btn-primary kb-reg-submit" type="submit" disabled={isSubmitting}>
            {isSubmitting ? (
              <>
                <LoaderCircle size={17} className="kb-reg-spinner" aria-hidden="true" />
                <span>Submitting request…</span>
              </>
            ) : (
              <span>Submit registration request</span>
            )}
          </button>
          <Link className="kb-btn kb-btn-ghost" to="/">
            Cancel
          </Link>
        </div>
      </form>
    </PublicLayout>
  )
}
