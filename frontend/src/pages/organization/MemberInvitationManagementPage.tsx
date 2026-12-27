import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ClipboardList, LoaderCircle, Mail, RefreshCw, Send, Shield, UserRound } from 'lucide-react'
import type { LoginMembership, LoginUser } from '../../api/auth.js'
import { isUnauthorizedError, normalizeApiError } from '../../api/errors.js'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.js'
import { PageHeader } from '../../components/ui/PageHeader.js'
import { Pagination } from '../../components/ui/Pagination.js'
import { EmptyState, ErrorNotice } from '../../components/ui/StateNotice.js'
import { StatusBadge, type StatusTone } from '../../components/ui/StatusBadge.js'
import { listDepartments, type Department } from '../../features/departments/api.js'
import type { CompanyRole } from '../../features/company-dashboard/api.js'
import {
  createMemberInvitation,
  listMemberInvitations,
  resendMemberInvitation,
  revokeMemberInvitation,
  type InvitableMemberRole,
  type MemberInvitation,
  type MemberInvitationListResponse,
  type MemberInvitationStatus,
} from '../../features/members/invitations.js'
import { OrganizationLayout } from '../../layouts/OrganizationLayout.js'
import './MemberInvitationManagementPage.css'

const PAGE_SIZE = 20
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const ALL_ROLES: InvitableMemberRole[] = ['Manager', 'HR', 'Employee']
const INVITATION_STATUSES: MemberInvitationStatus[] = ['pending', 'used', 'expired', 'revoked']

type Props = {
  accessToken: string
  user: LoginUser
  membership: LoginMembership
  onLogout: () => void
  onSwitchOrganization?: () => void
  onSessionExpired: () => void
}

type Confirmation = { kind: 'resend' | 'revoke'; invitation: MemberInvitation } | null
type InviteErrors = { email?: string; fullName?: string; role?: string; department?: string }

function roleLabel(role: string | null): string {
  return role === 'CompanyOwner' ? 'Company Owner' : role ?? 'Unassigned'
}

function invitationStatusLabel(status: MemberInvitationStatus): string {
  return status === 'used' ? 'Accepted' : status.charAt(0).toUpperCase() + status.slice(1)
}

function invitationStatusTone(status: MemberInvitationStatus): StatusTone {
  if (status === 'pending') return 'warning'
  if (status === 'used') return 'success'
  if (status === 'expired') return 'neutral'
  return 'danger'
}

function formatDate(value: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString(undefined, {
    year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  })
}

function canInviteRole(actorRole: CompanyRole, role: InvitableMemberRole): boolean {
  if (actorRole === 'CompanyOwner') return ALL_ROLES.includes(role)
  return (actorRole === 'HR' || actorRole === 'Manager') && role === 'Employee'
}

function canManageInvitation(actorRole: CompanyRole, actorDepartmentId: string | null, invitation: MemberInvitation): boolean {
  if (invitation.status === 'used') return false
  if (actorRole === 'CompanyOwner') return true
  if (invitation.role !== 'Employee') return false
  if (actorRole === 'HR') return true
  return actorRole === 'Manager' && Boolean(actorDepartmentId) && invitation.department_id === actorDepartmentId
}

function MemberInvitationManagementPage({
  accessToken,
  user,
  membership,
  onLogout,
  onSwitchOrganization,
  onSessionExpired,
}: Props) {
  const actorRole = membership.role as CompanyRole
  const [invitations, setInvitations] = useState<MemberInvitationListResponse | null>(null)
  const [departments, setDepartments] = useState<Department[]>([])
  const [departmentError, setDepartmentError] = useState<string | null>(null)
  const [departmentsLoading, setDepartmentsLoading] = useState(true)
  const [statusInput, setStatusInput] = useState<MemberInvitationStatus | ''>('')
  const [statusFilter, setStatusFilter] = useState<MemberInvitationStatus | ''>('')
  const [page, setPage] = useState(1)
  const [reloadCount, setReloadCount] = useState(0)
  const [departmentReloadCount, setDepartmentReloadCount] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [listError, setListError] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [email, setEmail] = useState('')
  const [fullName, setFullName] = useState('')
  const [inviteRole, setInviteRole] = useState<InvitableMemberRole>('Employee')
  const [departmentId, setDepartmentId] = useState(actorRole === 'Manager' ? membership.department_id ?? '' : '')
  const [inviteErrors, setInviteErrors] = useState<InviteErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [confirmation, setConfirmation] = useState<Confirmation>(null)
  const [actionPending, setActionPending] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [selectedInvitation, setSelectedInvitation] = useState<MemberInvitation | null>(null)
  const [refreshingDepartments, setRefreshingDepartments] = useState(false)
  const formDialogRef = useRef<HTMLDialogElement>(null)
  const formEmailRef = useRef<HTMLInputElement>(null)
  const detailsDialogRef = useRef<HTMLDialogElement>(null)
  const previousDetailsTrigger = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    document.title = `${membership.name} Invitations · KnowBase AI`
  }, [membership.name])

  useEffect(() => {
    if (actorRole === 'Employee') return
    const controller = new AbortController()
    listDepartments(accessToken, { page: 1, page_size: 100, is_active: true }, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        setDepartments(result.items)
        setDepartmentError(null)
      })
      .catch((requestError: unknown) => {
        if (controller.signal.aborted) return
        if (isUnauthorizedError(requestError)) {
          onSessionExpired()
          return
        }
        setDepartmentError(normalizeApiError(requestError, 'Active departments are unavailable.').message)
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setDepartmentsLoading(false)
          setRefreshingDepartments(false)
        }
      })
    return () => controller.abort()
  }, [accessToken, actorRole, onSessionExpired, departmentReloadCount])

  useEffect(() => {
    if (actorRole === 'Employee') return
    const controller = new AbortController()
    listMemberInvitations(accessToken, {
      page,
      page_size: PAGE_SIZE,
      ...(statusFilter ? { status: statusFilter } : {}),
    }, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        setInvitations(result)
        setListError(null)
      })
      .catch((requestError: unknown) => {
        if (controller.signal.aborted) return
        if (isUnauthorizedError(requestError)) {
          onSessionExpired()
          return
        }
        setListError(normalizeApiError(requestError, 'We couldn’t load member invitations. Please try again.').message)
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false)
          setIsRefreshing(false)
        }
      })
    return () => controller.abort()
  }, [accessToken, actorRole, onSessionExpired, page, reloadCount, statusFilter])

  useEffect(() => {
    const dialog = formDialogRef.current
    if (!dialog) return
    if (formOpen) {
      if (typeof dialog.showModal === 'function') {
        if (!dialog.open) dialog.showModal()
      } else dialog.setAttribute('open', '')
      formEmailRef.current?.focus()
    } else if (typeof dialog.close === 'function') {
      if (dialog.open) dialog.close()
    } else dialog.removeAttribute('open')
  }, [formOpen])

  useEffect(() => {
    const dialog = detailsDialogRef.current
    if (!dialog) return
    if (selectedInvitation) {
      if (typeof dialog.showModal === 'function') {
        if (!dialog.open) dialog.showModal()
      } else dialog.setAttribute('open', '')
    } else if (typeof dialog.close === 'function') {
      if (dialog.open) dialog.close()
    } else dialog.removeAttribute('open')
    if (!selectedInvitation && previousDetailsTrigger.current) {
      previousDetailsTrigger.current.focus()
      previousDetailsTrigger.current = null
    }
  }, [selectedInvitation])

  const refreshList = () => {
    if (isLoading || isRefreshing) return
    setIsRefreshing(true)
    setListError(null)
    setSuccessMessage('')
    setReloadCount((count) => count + 1)
  }

  const retryDepartments = () => {
    if (departmentsLoading || refreshingDepartments) return
    setRefreshingDepartments(true)
    setDepartmentError(null)
    setDepartmentReloadCount((count) => count + 1)
  }

  const applyStatusFilter = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setStatusFilter(statusInput)
    setPage(1)
    setIsLoading(true)
    setListError(null)
    setSuccessMessage('')
  }

  const closeInviteForm = () => {
    if (isSubmitting) return
    setFormOpen(false)
    setInviteErrors({})
    setFormError(null)
  }

  const submitInvitation = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSubmitting) return
    const normalizedEmail = email.trim().toLowerCase()
    const normalizedName = fullName.trim()
    const nextErrors: InviteErrors = {}
    if (!normalizedEmail) nextErrors.email = 'Enter an email address.'
    else if (!EMAIL_PATTERN.test(normalizedEmail)) nextErrors.email = 'Enter a valid email address.'
    if (!normalizedName) nextErrors.fullName = 'Enter the invitee’s full name.'
    else if (normalizedName.length > 255) nextErrors.fullName = 'Full name must be 255 characters or fewer.'
    if (!canInviteRole(actorRole, inviteRole)) nextErrors.role = 'You cannot assign this organization role.'
    const requiredDepartment = inviteRole === 'Employee' || actorRole === 'Manager'
    const effectiveDepartmentId = actorRole === 'Manager' ? membership.department_id ?? '' : departmentId
    if (requiredDepartment && !effectiveDepartmentId) {
      nextErrors.department = actorRole === 'Manager'
        ? 'A manager must have an active assigned department to invite employees.'
        : 'Select an active department for an Employee invitation.'
    } else if (effectiveDepartmentId && !departments.some((department) => department.id === effectiveDepartmentId)) {
      nextErrors.department = 'Select an active department in this organization.'
    }
    setInviteErrors(nextErrors)
    setFormError(null)
    if (Object.keys(nextErrors).length > 0) {
      if (nextErrors.email) formEmailRef.current?.focus()
      return
    }

    setIsSubmitting(true)
    try {
      await createMemberInvitation(accessToken, {
        email: normalizedEmail,
        full_name: normalizedName,
        role: inviteRole,
        ...(effectiveDepartmentId ? { department_id: effectiveDepartmentId } : {}),
      })
      closeInviteFormAfterSuccess()
      setSuccessMessage(`Invitation sent to ${normalizedEmail}. The recipient will receive an activation email.`)
      setPage(1)
      setIsLoading(true)
      setReloadCount((count) => count + 1)
    } catch (requestError) {
      if (isUnauthorizedError(requestError)) {
        onSessionExpired()
        return
      }
      setFormError(normalizeApiError(requestError, 'We couldn’t send this invitation. Please try again.').message)
    } finally {
      setIsSubmitting(false)
    }
  }

  const closeInviteFormAfterSuccess = () => {
    setFormOpen(false)
    setEmail('')
    setFullName('')
    setInviteRole(actorRole === 'CompanyOwner' ? 'Employee' : 'Employee')
    setDepartmentId(actorRole === 'Manager' ? membership.department_id ?? '' : '')
    setInviteErrors({})
    setFormError(null)
  }

  const confirmInvitationAction = async () => {
    if (!confirmation || actionPending) return
    setActionPending(true)
    setActionError(null)
    try {
      if (confirmation.kind === 'resend') {
        await resendMemberInvitation(accessToken, confirmation.invitation.id)
        setSuccessMessage(`A new activation email was sent to ${confirmation.invitation.email}.`)
      } else {
        await revokeMemberInvitation(accessToken, confirmation.invitation.id)
        setSuccessMessage(`The invitation for ${confirmation.invitation.email} was revoked.`)
      }
      setConfirmation(null)
      setIsLoading(true)
      setReloadCount((count) => count + 1)
    } catch (requestError) {
      if (isUnauthorizedError(requestError)) {
        onSessionExpired()
        return
      }
      setActionError(normalizeApiError(requestError, 'We couldn’t update this invitation. Please try again.').message)
    } finally {
      setActionPending(false)
    }
  }

  const closeActionConfirmation = () => {
    if (actionPending) return
    setConfirmation(null)
    setActionError(null)
  }

  const visibleDepartments = actorRole === 'Manager'
    ? departments.filter((department) => department.id === membership.department_id)
    : departments
  const requiredDepartment = inviteRole === 'Employee' || actorRole === 'Manager'
  const canSubmitInvitation = !isSubmitting
  const currentInvitation = confirmation?.invitation

  return (
    <OrganizationLayout
      role={actorRole}
      organizationName={membership.name}
      userFullName={user.full_name}
      onLogout={onLogout}
      onSwitchOrganization={onSwitchOrganization}
    >
      <div className="invitation-page">
        <PageHeader
          eyebrow="Organization workspace"
          title="Invitations"
          description="Send and manage organization membership invitations within your role’s access scope."
          actions={(
            <div className="invitation-page-actions">
              <button className="kb-btn kb-btn-secondary" type="button" onClick={refreshList} disabled={isLoading || isRefreshing}>
                {isRefreshing ? <><LoaderCircle size={15} className="loading-icon" aria-hidden="true" />Refreshing…</> : <><RefreshCw size={15} aria-hidden="true" />Refresh</>}
              </button>
              <button className="kb-btn kb-btn-primary" type="button" onClick={() => { setFormError(null); setInviteErrors({}); setFormOpen(true) }}>
                <Mail size={15} aria-hidden="true" /><span>Invite member</span>
              </button>
            </div>
          )}
        />

        {successMessage && <ErrorNotice tone="success" message={successMessage} onDismiss={() => setSuccessMessage('')} />}
        {departmentError && <ErrorNotice tone="warning" message={departmentError} onRetry={retryDepartments} retryLabel="Retry departments" />}

        <section className="invitation-content" aria-label="Member invitations">
          <div className="invitation-list-heading">
            <div>
              <h2>Organization invitations</h2>
              <p>{invitations ? `${invitations.total.toLocaleString()} ${invitations.total === 1 ? 'invitation' : 'invitations'} in your access scope` : 'Invitations visible in your access scope'}</p>
            </div>
          </div>

          <div className="kb-filters-panel">
            <form className="kb-filters-form invitation-filters" onSubmit={applyStatusFilter}>
              <div className="kb-filter-select-wrap">
                <label className="kb-filter-label" htmlFor="invitation-status-filter">Invitation status</label>
                <select id="invitation-status-filter" className="kb-control" value={statusInput} onChange={(event) => setStatusInput(event.target.value as MemberInvitationStatus | '')}>
                  <option value="">All statuses</option>
                  {INVITATION_STATUSES.map((status) => <option key={status} value={status}>{invitationStatusLabel(status)}</option>)}
                </select>
              </div>
              <div className="kb-filter-actions">
                <button className="kb-btn kb-btn-secondary" type="submit" disabled={isLoading}><ClipboardList size={15} aria-hidden="true" />Apply filter</button>
              </div>
            </form>
          </div>

          {isLoading && !invitations ? (
            <div className="invitation-loading" role="status" aria-label="Loading invitations" aria-busy="true">
              <LoaderCircle size={20} className="loading-icon" aria-hidden="true" /><span>Loading invitations…</span>
            </div>
          ) : listError ? (
            <ErrorNotice message={listError} onRetry={refreshList} />
          ) : invitations && invitations.items.length === 0 ? (
            <EmptyState
              icon={<Mail size={20} />}
              title={statusFilter ? `No ${invitationStatusLabel(statusFilter).toLowerCase()} invitations` : 'No invitations yet'}
              description={statusFilter ? 'Choose another status or clear the filter to see other invitations in your access scope.' : 'Invitations you are authorized to view will appear here.'}
              action={!statusFilter ? <button className="kb-btn kb-btn-primary" type="button" onClick={() => setFormOpen(true)}><Mail size={15} aria-hidden="true" />Invite a member</button> : undefined}
            />
          ) : invitations ? (
            <div className="invitation-table-card" aria-busy={isLoading}>
              {isLoading && <p className="invitation-updating" role="status">Updating invitation list…</p>}
              <div className="invitation-table-region" role="region" aria-label="Invitations table" tabIndex={0}>
                <table className="invitation-table">
                  <caption className="kb-visually-hidden">Member invitations for {membership.name}, limited to your access scope</caption>
                  <thead><tr><th scope="col">Invitee</th><th scope="col">Role</th><th scope="col">Department</th><th scope="col">Status</th><th scope="col">Invited</th><th scope="col">Expires</th><th scope="col"><span className="kb-visually-hidden">Actions</span></th></tr></thead>
                  <tbody>
                    {invitations.items.map((invitation) => {
                      const department = departments.find((item) => item.id === invitation.department_id)
                      const manageable = canManageInvitation(actorRole, membership.department_id, invitation)
                      return (
                        <tr key={invitation.id}>
                          <td data-label="Invitee"><span className="invitation-invitee"><strong>{invitation.full_name || 'Name not provided'}</strong><span>{invitation.email}</span></span></td>
                          <td data-label="Role"><span className="invitation-role"><Shield size={14} aria-hidden="true" />{roleLabel(invitation.role)}</span></td>
                          <td data-label="Department">{department?.name ?? (invitation.department_id ? 'Department unavailable' : 'Not assigned')}</td>
                          <td data-label="Status"><StatusBadge label={invitationStatusLabel(invitation.status)} tone={invitationStatusTone(invitation.status)} /></td>
                          <td data-label="Invited"><time dateTime={invitation.created_at}>{formatDate(invitation.created_at)}</time></td>
                          <td data-label="Expires"><time dateTime={invitation.expires_at}>{formatDate(invitation.expires_at)}</time></td>
                          <td data-label="Actions">
                            <div className="kb-row-actions">
                              <button className="kb-btn kb-btn-ghost kb-btn-sm" type="button" aria-label={`View invitation for ${invitation.email}`} onClick={(event) => { previousDetailsTrigger.current = event.currentTarget; setSelectedInvitation(invitation) }}><UserRound size={14} aria-hidden="true" /><span>Details</span></button>
                              {manageable && <>
                                <button className="kb-btn kb-btn-ghost kb-btn-sm" type="button" aria-label={`Resend invitation to ${invitation.email}`} onClick={() => { setActionError(null); setConfirmation({ kind: 'resend', invitation }) }}><Send size={14} aria-hidden="true" /><span>Resend</span></button>
                                {invitation.status !== 'revoked' && <button className="kb-btn kb-btn-danger-outline kb-btn-sm" type="button" aria-label={`Revoke invitation for ${invitation.email}`} onClick={() => { setActionError(null); setConfirmation({ kind: 'revoke', invitation }) }}>Revoke</button>}
                              </>}
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <Pagination page={invitations.page} pageSize={invitations.page_size} total={invitations.total} disabled={isLoading} itemLabel="invitations" onPageChange={(nextPage) => { setPage(nextPage); setIsLoading(true); setListError(null) }} />
              <p className="invitation-safety-note">Activation links are sent by email. For security, invitation tokens are never displayed here.</p>
            </div>
          ) : null}
        </section>
      </div>

      <dialog ref={formDialogRef} className="kb-dialog invitation-dialog" aria-labelledby="invite-member-title" onCancel={(event) => { event.preventDefault(); closeInviteForm() }}>
        <div className="kb-dialog-body">
          <div className="kb-dialog-header">
            <h2 className="kb-dialog-title" id="invite-member-title">Invite a member</h2>
            <button type="button" className="kb-dialog-close" aria-label="Close invitation form" onClick={closeInviteForm} disabled={isSubmitting}>×</button>
          </div>
          <p className="kb-dialog-description">Send a one-time activation email to join {membership.name}. The account is created after the recipient completes activation.</p>
          <form className="invitation-form" onSubmit={submitInvitation} noValidate>
            {formError && <ErrorNotice message={formError} />}
            <div className="invitation-field">
              <label className="kb-filter-label" htmlFor="invitee-full-name">Full name</label>
              <input id="invitee-full-name" className="kb-control" type="text" autoComplete="name" maxLength={255} value={fullName} onChange={(event) => { setFullName(event.target.value); setInviteErrors((current) => ({ ...current, fullName: undefined })); setFormError(null) }} aria-invalid={Boolean(inviteErrors.fullName)} aria-describedby={inviteErrors.fullName ? 'invitee-full-name-error' : undefined} disabled={isSubmitting} required />
              {inviteErrors.fullName && <p className="invitation-field-error" id="invitee-full-name-error">{inviteErrors.fullName}</p>}
            </div>
            <div className="invitation-field">
              <label className="kb-filter-label" htmlFor="invitee-email">Email address</label>
              <input ref={formEmailRef} id="invitee-email" className="kb-control" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} value={email} onChange={(event) => { setEmail(event.target.value); setInviteErrors((current) => ({ ...current, email: undefined })); setFormError(null) }} aria-invalid={Boolean(inviteErrors.email)} aria-describedby={inviteErrors.email ? 'invitee-email-error' : undefined} disabled={isSubmitting} required />
              {inviteErrors.email && <p className="invitation-field-error" id="invitee-email-error">{inviteErrors.email}</p>}
            </div>
            <div className="invitation-field">
              <label className="kb-filter-label" htmlFor="invitee-role">Organization role</label>
              <select id="invitee-role" className="kb-control" value={inviteRole} onChange={(event) => { setInviteRole(event.target.value as InvitableMemberRole); setInviteErrors((current) => ({ ...current, role: undefined, department: undefined })); setFormError(null) }} disabled={isSubmitting}>
                {ALL_ROLES.filter((role) => canInviteRole(actorRole, role)).map((role) => <option value={role} key={role}>{role}</option>)}
              </select>
              {inviteErrors.role && <p className="invitation-field-error">{inviteErrors.role}</p>}
            </div>
            <div className="invitation-field">
              <label className="kb-filter-label" htmlFor="invitee-department">Department{requiredDepartment ? ' (required)' : ' (optional)'}</label>
              <select id="invitee-department" className="kb-control" value={actorRole === 'Manager' ? membership.department_id ?? '' : departmentId} onChange={(event) => { setDepartmentId(event.target.value); setInviteErrors((current) => ({ ...current, department: undefined })); setFormError(null) }} disabled={isSubmitting || departmentsLoading || Boolean(departmentError) || actorRole === 'Manager' || visibleDepartments.length === 0} required={requiredDepartment}>
                <option value="">{departmentsLoading ? 'Loading departments…' : visibleDepartments.length ? 'No department' : 'No active departments available'}</option>
                {visibleDepartments.map((department) => <option value={department.id} key={department.id}>{department.name}</option>)}
              </select>
              {inviteErrors.department && <p className="invitation-field-error">{inviteErrors.department}</p>}
              {actorRole === 'Manager' && <p className="invitation-field-help">Employees can only be invited to your assigned department.</p>}
              {inviteRole === 'Employee' && !departmentsLoading && !departmentError && visibleDepartments.length === 0 && <p className="invitation-field-help">An active department is required to invite an Employee.</p>}
            </div>
            <div className="kb-dialog-actions">
              <button type="button" className="kb-btn kb-btn-secondary" onClick={closeInviteForm} disabled={isSubmitting}>Cancel</button>
              <button type="submit" className="kb-btn kb-btn-primary" disabled={!canSubmitInvitation}>
                {isSubmitting ? <><LoaderCircle size={15} className="loading-icon" aria-hidden="true" /><span>Sending…</span></> : <><Mail size={15} aria-hidden="true" /><span>Send invitation</span></>}
              </button>
            </div>
          </form>
        </div>
      </dialog>

      <dialog ref={detailsDialogRef} className="kb-dialog invitation-dialog" aria-labelledby="invitation-details-title" onCancel={(event) => { event.preventDefault(); setSelectedInvitation(null) }}>
        {selectedInvitation && <div className="kb-dialog-body">
          <div className="kb-dialog-header">
            <h2 className="kb-dialog-title" id="invitation-details-title">Invitation details</h2>
            <button type="button" className="kb-dialog-close" aria-label="Close invitation details" onClick={() => setSelectedInvitation(null)}>×</button>
          </div>
          <dl className="invitation-detail-list">
            <div><dt>Invitee</dt><dd>{selectedInvitation.full_name || 'Name not provided'} · {selectedInvitation.email}</dd></div>
            <div><dt>Status</dt><dd><StatusBadge label={invitationStatusLabel(selectedInvitation.status)} tone={invitationStatusTone(selectedInvitation.status)} /></dd></div>
            <div><dt>Organization role</dt><dd>{roleLabel(selectedInvitation.role)}</dd></div>
            <div><dt>Department</dt><dd>{departments.find((department) => department.id === selectedInvitation.department_id)?.name ?? (selectedInvitation.department_id ? `Department ID ${selectedInvitation.department_id}` : 'Not assigned')}</dd></div>
            <div><dt>Invited</dt><dd><time dateTime={selectedInvitation.created_at}>{formatDate(selectedInvitation.created_at)}</time></dd></div>
            <div><dt>Expires</dt><dd><time dateTime={selectedInvitation.expires_at}>{formatDate(selectedInvitation.expires_at)}</time></dd></div>
            <div><dt>Invited by (user ID)</dt><dd>{selectedInvitation.invited_by ?? 'Not available'}</dd></div>
            <div><dt>Accepted</dt><dd>{formatDate(selectedInvitation.used_at)}</dd></div>
            <div><dt>Revoked</dt><dd>{formatDate(selectedInvitation.revoked_at)}</dd></div>
          </dl>
          <p className="invitation-safety-note">Invitation tokens are not included in the API response and are never displayed.</p>
          <div className="kb-dialog-actions"><button className="kb-btn kb-btn-secondary" type="button" onClick={() => setSelectedInvitation(null)}>Close</button></div>
        </div>}
      </dialog>

      <ConfirmDialog
        open={Boolean(confirmation)}
        title={confirmation?.kind === 'resend' ? 'Resend invitation email?' : 'Revoke invitation?'}
        description={confirmation?.kind === 'resend'
          ? `Send a fresh activation link to ${currentInvitation?.email}? Any previous unused link for this invitation will be replaced.`
          : `Revoke the invitation for ${currentInvitation?.email}? The current activation link will no longer be usable.`}
        confirmLabel={confirmation?.kind === 'resend' ? 'Resend invitation' : 'Revoke invitation'}
        tone={confirmation?.kind === 'revoke' ? 'danger' : 'primary'}
        isPending={actionPending}
        errorMessage={actionError}
        onConfirm={confirmInvitationAction}
        onCancel={closeActionConfirmation}
      />
    </OrganizationLayout>
  )
}

export default MemberInvitationManagementPage