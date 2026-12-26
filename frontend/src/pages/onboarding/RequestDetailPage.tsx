import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  Download,
  FileText,
  LoaderCircle,
  Mail,
  RefreshCw,
  XCircle,
} from 'lucide-react'
import type { LoginUser } from '../../api/auth.js'
import { isUnauthorizedError, normalizeApiError } from '../../api/errors.js'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.js'
import { PageHeader } from '../../components/ui/PageHeader.js'
import { EmptyState, ErrorNotice } from '../../components/ui/StateNotice.js'
import { StatusBadge } from '../../components/ui/StatusBadge.js'
import { RejectRequestDialog } from '../../features/company-requests/RejectRequestDialog.js'
import {
  approveCompanyRequest,
  downloadCompanyRequestDocument,
  formatFileSize,
  getCompanyRequest,
  getCompanyRequestStatusMeta,
  normalizeBlobApiError,
  resendCompanyRequestActivation,
  type CompanyRequestItem,
  type RegistrationDocumentSummary,
} from '../../features/company-requests/api.js'
import { formatDashboardDate } from '../../features/platform/formatters.js'
import '../../features/platform/PlatformDashboard.css'
import { PlatformLayout, type PlatformRole } from '../../layouts/PlatformLayout.js'
import './RequestDetailPage.css'

type RequestDetailPageProps = {
  accessToken: string
  user: LoginUser
  onLogout: () => void
  onSessionExpired: () => void
}

type ConfirmAction = 'approve' | 'resend' | null

function saveDownloadedPdf(blob: Blob, filename: string) {
  const objectUrl = URL.createObjectURL(blob)
  try {
    const anchor = document.createElement('a')
    anchor.href = objectUrl
    anchor.download = filename
    document.body.appendChild(anchor)
    anchor.click()
    document.body.removeChild(anchor)
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

export default function RequestDetailPage({
  accessToken,
  user,
  onLogout,
  onSessionExpired,
}: RequestDetailPageProps) {
  const { requestId = '' } = useParams<{ requestId: string }>()
  const platformRole: PlatformRole = user.role === 'SuperAdmin' ? 'SuperAdmin' : 'Admin'

  const [requestData, setRequestData] = useState<CompanyRequestItem | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState<{ message: string; notFound: boolean } | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null)
  const [isActionPending, setIsActionPending] = useState(false)
  const [dialogError, setDialogError] = useState<string | null>(null)
  const [isRejectOpen, setIsRejectOpen] = useState(false)

  const [downloadingDocId, setDownloadingDocId] = useState<string | null>(null)
  const [downloadError, setDownloadError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'danger'; message: string } | null>(
    null,
  )

  useEffect(() => {
    document.title = requestData
      ? `${requestData.company_name} · Request Review · KnowBase AI`
      : 'Request Details · KnowBase AI'
  }, [requestData])

  useEffect(() => {
    const controller = new AbortController()
    let active = true

    getCompanyRequest(accessToken, requestId, controller.signal)
      .then((item) => {
        if (!active) return
        setRequestData(item)
        setLoadError(null)
      })
      .catch((error: unknown) => {
        if (!active || controller.signal.aborted) return
        if (isUnauthorizedError(error)) {
          onSessionExpired()
          return
        }
        const normalized = normalizeApiError(
          error,
          'We couldn’t load this company registration request.',
        )
        setLoadError({
          message: normalized.message,
          notFound: normalized.kind === 'not_found',
        })
      })
      .finally(() => {
        if (active) setIsLoading(false)
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [accessToken, onSessionExpired, reloadKey, requestId])

  const triggerReload = () => {
    setIsLoading(true)
    setLoadError(null)
    setDownloadError(null)
    setReloadKey((key) => key + 1)
  }

  const handleConfirmAction = async () => {
    if (!requestData || !confirmAction || isActionPending) return

    setDialogError(null)
    setIsActionPending(true)
    try {
      if (confirmAction === 'approve') {
        const updated = await approveCompanyRequest(accessToken, requestData.id)
        setRequestData(updated)
        setConfirmAction(null)
        setFeedback({
          tone: 'success',
          message: `Approved ${updated.company_name}. A one-time owner activation link has been queued for ${updated.email}.`,
        })
      } else {
        const updated = await resendCompanyRequestActivation(accessToken, requestData.id)
        setRequestData(updated)
        setConfirmAction(null)
        setFeedback({
          tone: 'success',
          message: `Sent a new owner activation email to ${updated.email}. Previous unused links are now invalidated.`,
        })
      }
    } catch (error) {
      if (isUnauthorizedError(error)) {
        onSessionExpired()
        return
      }
      const normalized = normalizeApiError(
        error,
        'Unable to complete this action. Please try again.',
      )
      setDialogError(normalized.detail ?? normalized.message)
    } finally {
      setIsActionPending(false)
    }
  }

  const handleDownloadDocument = async (doc: RegistrationDocumentSummary) => {
    if (!requestData || downloadingDocId) return

    setDownloadError(null)
    setDownloadingDocId(doc.id)
    try {
      const blob = await downloadCompanyRequestDocument(accessToken, requestData.id, doc.id)
      saveDownloadedPdf(blob, doc.original_name)
    } catch (error) {
      if (isUnauthorizedError(error)) {
        onSessionExpired()
        return
      }
      const normalized = await normalizeBlobApiError(
        error,
        `Unable to download ${doc.original_name}.`,
      )
      setDownloadError(normalized.message)
    } finally {
      setDownloadingDocId(null)
    }
  }

  const statusMeta = requestData ? getCompanyRequestStatusMeta(requestData.status) : null
  const documents = requestData?.documents ?? []
  const isPendingStatus = requestData?.status === 'pending'
  const isApprovedStatus = requestData?.status === 'approved'
  const isRejectedStatus = requestData?.status === 'rejected'

  return (
    <PlatformLayout role={platformRole} userFullName={user.full_name} onLogout={onLogout}>
      <div className="kb-req-detail">
        <div className="kb-req-detail-back-row">
          <Link className="kb-btn kb-btn-ghost kb-btn-sm" to="/platform/requests">
            <ArrowLeft size={15} aria-hidden="true" />
            <span>Back to requests</span>
          </Link>
        </div>

        <PageHeader
          eyebrow="Onboarding review"
          title={requestData ? requestData.company_name : 'Request Details'}
          description="Inspect applicant details, download submitted verification PDFs, and perform review actions."
          actions={
            !loadError?.notFound ? (
              <button
                type="button"
                className="kb-btn kb-btn-secondary"
                onClick={triggerReload}
                disabled={isLoading || isActionPending}
              >
                <RefreshCw size={15} aria-hidden="true" />
                <span>{isLoading ? 'Refreshing…' : 'Refresh'}</span>
              </button>
            ) : undefined
          }
        />

        {feedback && (
          <ErrorNotice
            message={feedback.message}
            tone={feedback.tone}
            onDismiss={() => setFeedback(null)}
          />
        )}

        {isLoading && !requestData && !loadError ? (
          <div className="platform-skeleton-panel" role="status" aria-busy="true">
            <span className="kb-visually-hidden">Loading registration request details…</span>
            <div className="kb-skeleton platform-skeleton-line-sm" aria-hidden="true" />
            <div className="kb-skeleton platform-skeleton-row" aria-hidden="true" />
            <div className="kb-skeleton platform-skeleton-row" aria-hidden="true" />
          </div>
        ) : loadError?.notFound ? (
          <EmptyState
            icon={<ClipboardList size={20} />}
            title="Registration request not found"
            description={loadError.message}
            action={(
              <Link className="kb-btn kb-btn-primary" to="/platform/requests">
                Return to registration requests
              </Link>
            )}
          />
        ) : loadError ? (
          <ErrorNotice
            message={loadError.message}
            tone="danger"
            onRetry={triggerReload}
          />
        ) : requestData && statusMeta ? (
          <>
            <section className="kb-req-status-card" aria-labelledby="request-status-heading">
              <div className="kb-req-status-copy">
                <div className="kb-req-status-badges">
                  <h2 id="request-status-heading" className="kb-req-section-title">
                    Review status
                  </h2>
                  <StatusBadge label={statusMeta.label} tone={statusMeta.tone} />
                </div>

                {requestData.status === 'pending' && (
                  <p className="kb-req-status-help">
                    This request is awaiting review. Approving generates a one-time owner activation
                    link for <strong>{requestData.email}</strong>; the organization is created once
                    the owner completes activation.
                  </p>
                )}

                {requestData.status === 'approved' && (
                  <p className="kb-req-status-help">
                    Approved{requestData.reviewed_at ? ` on ${formatDashboardDate(requestData.reviewed_at)}` : ''}.
                    Waiting for <strong>{requestData.owner_name}</strong> ({requestData.email}) to
                    activate the owner account and initialize the organization.
                  </p>
                )}

                {requestData.status === 'activated' && (
                  <p className="kb-req-status-help">
                    Owner activation completed and the organization workspace is active.
                  </p>
                )}

                {requestData.status === 'rejected' && (
                  <div className="kb-req-rejection-box">
                    <strong>Rejection reason:</strong>
                    <p>{requestData.rejection_reason ?? 'No reason recorded.'}</p>
                  </div>
                )}
              </div>

              {(isPendingStatus || isApprovedStatus) && (
                <div className="kb-req-status-actions">
                  {isPendingStatus && (
                    <>
                      <button
                        type="button"
                        className="kb-btn kb-btn-primary"
                        onClick={() => {
                          setDialogError(null)
                          setConfirmAction('approve')
                        }}
                      >
                        <CheckCircle2 size={16} aria-hidden="true" />
                        <span>Approve request</span>
                      </button>
                      <button
                        type="button"
                        className="kb-btn kb-btn-danger-outline"
                        onClick={() => setIsRejectOpen(true)}
                      >
                        <XCircle size={16} aria-hidden="true" />
                        <span>Reject request</span>
                      </button>
                    </>
                  )}

                  {isApprovedStatus && (
                    <button
                      type="button"
                      className="kb-btn kb-btn-primary"
                      onClick={() => {
                        setDialogError(null)
                        setConfirmAction('resend')
                      }}
                    >
                      <Mail size={16} aria-hidden="true" />
                      <span>Resend activation email</span>
                    </button>
                  )}
                </div>
              )}
            </section>

            <section className="platform-panel kb-req-info-panel" aria-labelledby="applicant-info-heading">
              <div className="platform-panel-header">
                <div>
                  <h2 id="applicant-info-heading" className="platform-panel-title">
                    Applicant & Request Metadata
                  </h2>
                  <p className="platform-panel-subtitle">
                    Details submitted for company onboarding review
                  </p>
                </div>
              </div>

              <dl className="kb-req-dl">
                <div>
                  <dt>Request ID</dt>
                  <dd>
                    <code className="platform-code">{requestData.id}</code>
                  </dd>
                </div>
                <div>
                  <dt>Company name</dt>
                  <dd>{requestData.company_name}</dd>
                </div>
                <div>
                  <dt>Owner / contact</dt>
                  <dd>{requestData.owner_name}</dd>
                </div>
                <div>
                  <dt>Email</dt>
                  <dd>{requestData.email}</dd>
                </div>
                <div>
                  <dt>Phone</dt>
                  <dd>{requestData.phone || '—'}</dd>
                </div>
                <div>
                  <dt>Submitted</dt>
                  <dd>{formatDashboardDate(requestData.created_at)}</dd>
                </div>
                <div>
                  <dt>Reviewed</dt>
                  <dd>
                    {requestData.reviewed_at ? formatDashboardDate(requestData.reviewed_at) : 'Not yet reviewed'}
                  </dd>
                </div>
                <div>
                  <dt>Reviewer ID</dt>
                  <dd>
                    {requestData.reviewed_by ? (
                      <code className="platform-code">{requestData.reviewed_by}</code>
                    ) : (
                      '—'
                    )}
                  </dd>
                </div>
                <div>
                  <dt>Linked organization</dt>
                  <dd>
                    {requestData.organization_id ? (
                      <code className="platform-code">{requestData.organization_id}</code>
                    ) : (
                      'Not activated yet'
                    )}
                  </dd>
                </div>
                <div>
                  <dt>Last updated</dt>
                  <dd>{formatDashboardDate(requestData.updated_at)}</dd>
                </div>
              </dl>
            </section>

            <section className="platform-panel" aria-labelledby="documents-heading">
              <div className="platform-panel-header">
                <div>
                  <h2 id="documents-heading" className="platform-panel-title">
                    Submitted Verification Documents
                  </h2>
                  <p className="platform-panel-subtitle">
                    {isRejectedStatus
                      ? 'Uploaded PDF files are deleted from server storage when a request is rejected.'
                      : 'Authorized PDF downloads require an active platform administrator session.'}
                  </p>
                </div>
                <span className="platform-panel-count">
                  {documents.length}{' '}
                  {documents.length === 1 ? 'document' : 'documents'}
                </span>
              </div>

              {downloadError && (
                <div className="kb-req-doc-error-wrap">
                  <ErrorNotice
                    message={downloadError}
                    tone="danger"
                    onDismiss={() => setDownloadError(null)}
                  />
                </div>
              )}

              {documents.length === 0 ? (
                <div className="platform-panel-body-padded">
                  <EmptyState
                    icon={<FileText size={20} />}
                    title="No supporting documents recorded"
                    description="No document metadata was attached to this registration request."
                  />
                </div>
              ) : (
                <ul className="kb-req-doc-list">
                  {documents.map((doc) => {
                    const isDownloading = downloadingDocId === doc.id
                    return (
                      <li key={doc.id} className="kb-req-doc-item">
                        <div className="kb-req-doc-meta">
                          <span className="kb-req-doc-icon" aria-hidden="true">
                            <FileText size={17} />
                          </span>
                          <div className="kb-req-doc-text">
                            <span className="kb-req-doc-name">{doc.original_name}</span>
                            <span className="kb-req-doc-sub">
                              {formatFileSize(doc.size_bytes)} · Uploaded{' '}
                              {formatDashboardDate(doc.created_at)}
                            </span>
                          </div>
                        </div>

                        {isRejectedStatus ? (
                          <StatusBadge label="Removed on rejection" tone="neutral" />
                        ) : (
                          <button
                            type="button"
                            className="kb-btn kb-btn-secondary kb-btn-sm"
                            onClick={() => handleDownloadDocument(doc)}
                            disabled={Boolean(downloadingDocId)}
                            aria-label={`Download ${doc.original_name}`}
                          >
                            {isDownloading ? (
                              <>
                                <LoaderCircle size={14} className="loading-icon" aria-hidden="true" />
                                <span>Downloading…</span>
                              </>
                            ) : (
                              <>
                                <Download size={14} aria-hidden="true" />
                                <span>Download PDF</span>
                              </>
                            )}
                          </button>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          </>
        ) : null}

        <ConfirmDialog
          open={confirmAction !== null && Boolean(requestData)}
          title={
            confirmAction === 'approve'
              ? 'Approve registration request?'
              : 'Resend owner activation email?'
          }
          description={
            confirmAction === 'approve'
              ? `Approving ${requestData?.company_name ?? ''} sends a one-time owner activation link to ${requestData?.email ?? ''}. This cannot be undone.`
              : `This generates a new one-time activation link for ${requestData?.email ?? ''} and invalidates previously issued links.`
          }
          confirmLabel={confirmAction === 'approve' ? 'Approve request' : 'Send activation email'}
          tone="primary"
          isPending={isActionPending}
          errorMessage={dialogError}
          onConfirm={handleConfirmAction}
          onCancel={() => {
            if (isActionPending) return
            setConfirmAction(null)
            setDialogError(null)
          }}
        />

        {requestData && (
          <RejectRequestDialog
            open={isRejectOpen}
            accessToken={accessToken}
            request={requestData}
            onClose={() => setIsRejectOpen(false)}
            onRejected={(updated) => {
              setIsRejectOpen(false)
              setRequestData(updated)
              setFeedback({
                tone: 'success',
                message: `Rejected registration request for ${updated.company_name} and notified ${updated.email}.`,
              })
            }}
            onSessionExpired={onSessionExpired}
          />
        )}
      </div>
    </PlatformLayout>
  )
}
