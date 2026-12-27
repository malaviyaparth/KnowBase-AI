import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Building2, Eye, LoaderCircle, Pencil, Plus, RefreshCw, Search, ToggleLeft, ToggleRight } from 'lucide-react'
import type { LoginMembership, LoginUser } from '../../api/auth.js'
import { isUnauthorizedError, normalizeApiError } from '../../api/errors.js'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.js'
import { PageHeader } from '../../components/ui/PageHeader.js'
import { Pagination } from '../../components/ui/Pagination.js'
import { EmptyState, ErrorNotice } from '../../components/ui/StateNotice.js'
import { StatusBadge } from '../../components/ui/StatusBadge.js'
import {
  createDepartment,
  getDepartment,
  listDepartments,
  setDepartmentStatus,
  updateDepartment,
  type Department,
  type DepartmentListResponse,
  type DepartmentPayload,
} from '../../features/departments/api.js'
import type { CompanyRole } from '../../features/company-dashboard/api.js'
import { OrganizationLayout } from '../../layouts/OrganizationLayout.js'
import './DepartmentManagementPage.css'

const PAGE_SIZE = 20

type DepartmentManagementPageProps = {
  accessToken: string
  user: LoginUser
  membership: LoginMembership
  onLogout: () => void
  onSwitchOrganization?: () => void
  onSessionExpired: () => void
}

type PageError = { message: string; forbidden: boolean } | null
type DepartmentFormProps = {
  mode: 'create' | 'edit'
  department?: Department
  isPending: boolean
  errorMessage: string | null
  onCancel: () => void
  onSubmit: (payload: DepartmentPayload) => Promise<void>
}

function DepartmentForm({ mode, department, isPending, errorMessage, onCancel, onSubmit }: DepartmentFormProps) {
  const [name, setName] = useState(department?.name ?? '')
  const [description, setDescription] = useState(department?.description ?? '')
  const [nameError, setNameError] = useState('')
  const nameRef = useRef<HTMLInputElement>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && typeof dialog.showModal === 'function' && !dialog.open) dialog.showModal()
    else dialog?.setAttribute('open', '')
    nameRef.current?.focus()
  }, [])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const cleanName = name.trim()
    if (!cleanName) {
      setNameError('Enter a department name.')
      nameRef.current?.focus()
      return
    }
    if (cleanName.length > 255) {
      setNameError('Department names must be 255 characters or fewer.')
      nameRef.current?.focus()
      return
    }
    setNameError('')
    await onSubmit({ name: cleanName, description: description.trim() || null })
  }

  return (
    <dialog
      ref={dialogRef}
      className="kb-dialog department-dialog"
      aria-labelledby="department-form-title"
      onCancel={(event) => { event.preventDefault(); if (!isPending) onCancel() }}
    >
      <form className="department-form" onSubmit={handleSubmit} noValidate>
        <div className="kb-dialog-header">
          <h2 id="department-form-title" className="kb-dialog-title">
            {mode === 'create' ? 'Create department' : 'Edit department'}
          </h2>
          <button className="kb-dialog-close" type="button" onClick={onCancel} disabled={isPending} aria-label="Close dialog">×</button>
        </div>
        <p className="kb-dialog-description">Department names are unique within this organization.</p>
        {errorMessage && <ErrorNotice message={errorMessage} />}
        <div className="department-form-field">
          <label className="kb-filter-label" htmlFor="department-name">Department name <span aria-hidden="true">*</span></label>
          <input
            ref={nameRef}
            id="department-name"
            className="kb-control"
            value={name}
            maxLength={255}
            required
            aria-invalid={Boolean(nameError)}
            aria-describedby={nameError ? 'department-name-error' : undefined}
            onChange={(event) => { setName(event.target.value); setNameError('') }}
            onBlur={() => { if (!name.trim()) setNameError('Enter a department name.') }}
          />
          {nameError && <p className="department-field-error" id="department-name-error">{nameError}</p>}
        </div>
        <div className="department-form-field">
          <label className="kb-filter-label" htmlFor="department-description">Description <span className="department-optional">(optional)</span></label>
          <textarea
            id="department-description"
            className="kb-control department-textarea"
            value={description}
            rows={4}
            onChange={(event) => setDescription(event.target.value)}
          />
        </div>
        <div className="kb-dialog-actions">
          <button className="kb-btn kb-btn-secondary" type="button" onClick={onCancel} disabled={isPending}>Cancel</button>
          <button className="kb-btn kb-btn-primary" type="submit" disabled={isPending}>
            {isPending ? <><LoaderCircle size={15} className="loading-icon" aria-hidden="true" />Saving…</> : mode === 'create' ? 'Create department' : 'Save changes'}
          </button>
        </div>
      </form>
    </dialog>
  )
}

function DepartmentManagementPage({
  accessToken,
  user,
  membership,
  onLogout,
  onSwitchOrganization,
  onSessionExpired,
}: DepartmentManagementPageProps) {
  const role = membership.role as CompanyRole
  const canManage = role === 'CompanyOwner' || role === 'HR'
  const [result, setResult] = useState<DepartmentListResponse | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [error, setError] = useState<PageError>(null)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [activeFilter, setActiveFilter] = useState('')
  const [page, setPage] = useState(1)
  const [reloadCount, setReloadCount] = useState(0)
  const [formMode, setFormMode] = useState<{ mode: 'create' } | { mode: 'edit'; department: Department } | null>(null)
  const [formPending, setFormPending] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState('')
  const [departmentToToggle, setDepartmentToToggle] = useState<Department | null>(null)
  const [togglePending, setTogglePending] = useState(false)
  const [toggleError, setToggleError] = useState<string | null>(null)
  const [detailsId, setDetailsId] = useState<string | null>(null)
  const [details, setDetails] = useState<Department | null>(null)
  const [detailsLoading, setDetailsLoading] = useState(false)
  const [detailsError, setDetailsError] = useState<string | null>(null)
  const [detailsReloadCount, setDetailsReloadCount] = useState(0)
  const detailsDialogRef = useRef<HTMLDialogElement>(null)
  const detailsTriggerRef = useRef<HTMLButtonElement | null>(null)
  const formTriggerRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    document.title = `${membership.name} Departments · KnowBase AI`
  }, [membership.name])

  useEffect(() => {
    if (formMode || !formTriggerRef.current) return
    formTriggerRef.current.focus()
    formTriggerRef.current = null
  }, [formMode])

  useEffect(() => {
    if (detailsId || !detailsTriggerRef.current) return
    detailsTriggerRef.current.focus()
    detailsTriggerRef.current = null
  }, [detailsId])

  useEffect(() => {
    if (role === 'Employee') return
    const controller = new AbortController()
    const params = {
      page,
      page_size: PAGE_SIZE,
      ...(search ? { search } : {}),
      ...(activeFilter ? { is_active: activeFilter === 'active' } : {}),
    }
    listDepartments(accessToken, params, controller.signal)
      .then((response) => {
        if (controller.signal.aborted) return
        setResult(response)
        setError(null)
      })
      .catch((requestError: unknown) => {
        if (controller.signal.aborted) return
        if (isUnauthorizedError(requestError)) {
          onSessionExpired()
          return
        }
        const normalized = normalizeApiError(requestError, 'We couldn’t load departments. Please try again.')
        setError({ message: normalized.message, forbidden: normalized.kind === 'forbidden' })
      })
      .finally(() => {
        if (controller.signal.aborted) return
        setIsLoading(false)
        setIsRefreshing(false)
      })
    return () => controller.abort()
  }, [accessToken, activeFilter, onSessionExpired, page, reloadCount, role, search])

  const handleSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const nextSearch = searchInput.trim()
    setSuccessMessage('')
    setIsLoading(true)
    setError(null)
    if (page !== 1) setPage(1)
    if (search === nextSearch && page === 1) setReloadCount((count) => count + 1)
    else setSearch(nextSearch)
  }

  const handleFilterChange = (nextFilter: string) => {
    setActiveFilter(nextFilter)
    setPage(1)
    setIsLoading(true)
    setError(null)
    setSuccessMessage('')
  }

  const handleRefresh = () => {
    if (isLoading || isRefreshing) return
    setIsRefreshing(true)
    setError(null)
    setSuccessMessage('')
    setReloadCount((count) => count + 1)
  }

  const handleFormSubmit = async (payload: DepartmentPayload) => {
    if (!formMode || formPending) return
    setFormPending(true)
    setFormError(null)
    try {
      if (formMode.mode === 'create') {
        await createDepartment(accessToken, payload)
        setSuccessMessage('Department created successfully.')
      } else {
        await updateDepartment(accessToken, formMode.department.id, payload)
        setSuccessMessage('Department updated successfully.')
      }
      setFormMode(null)
      setIsLoading(true)
      setReloadCount((count) => count + 1)
    } catch (requestError) {
      if (isUnauthorizedError(requestError)) {
        onSessionExpired()
        return
      }
      setFormError(normalizeApiError(requestError, 'We couldn’t save the department. Please try again.').message)
    } finally {
      setFormPending(false)
    }
  }

  const handleToggleStatus = async () => {
    if (!departmentToToggle || togglePending) return
    setTogglePending(true)
    setToggleError(null)
    try {
      const nextActive = !departmentToToggle.is_active
      await setDepartmentStatus(accessToken, departmentToToggle.id, nextActive)
      setSuccessMessage(`${departmentToToggle.name} ${nextActive ? 'activated' : 'deactivated'} successfully.`)
      setDepartmentToToggle(null)
      setIsLoading(true)
      setReloadCount((count) => count + 1)
    } catch (requestError) {
      if (isUnauthorizedError(requestError)) {
        onSessionExpired()
        return
      }
      setToggleError(normalizeApiError(requestError, 'We couldn’t update the department status. Please try again.').message)
    } finally {
      setTogglePending(false)
    }
  }

  const openDetails = (departmentId: string, trigger: HTMLButtonElement) => {
    detailsTriggerRef.current = trigger
    setDetailsId(departmentId)
    setDetails(null)
    setDetailsError(null)
    setDetailsLoading(true)
  }

  const closeDetails = () => {
    setDetailsId(null)
    setDetails(null)
    setDetailsError(null)
  }

  useEffect(() => {
    if (!detailsId) return
    const dialog = detailsDialogRef.current
    if (dialog && typeof dialog.showModal === 'function' && !dialog.open) dialog.showModal()
    else dialog?.setAttribute('open', '')
    const controller = new AbortController()
    getDepartment(accessToken, detailsId, controller.signal)
      .then((department) => { if (!controller.signal.aborted) setDetails(department) })
      .catch((requestError: unknown) => {
        if (controller.signal.aborted) return
        if (isUnauthorizedError(requestError)) {
          onSessionExpired()
          return
        }
        setDetailsError(normalizeApiError(requestError, 'We couldn’t load department details. Please try again.').message)
      })
      .finally(() => { if (!controller.signal.aborted) setDetailsLoading(false) })
    return () => controller.abort()
  }, [accessToken, detailsId, detailsReloadCount, onSessionExpired])

  const retryDetails = () => {
    if (!detailsId || detailsLoading) return
    setDetailsLoading(true)
    setDetailsError(null)
    setDetailsReloadCount((count) => count + 1)
  }

  const closeForm = () => {
    if (formPending) return
    setFormMode(null)
    setFormError(null)
  }

  const openCreateForm = (trigger: HTMLButtonElement) => {
    formTriggerRef.current = trigger
    setFormError(null)
    setFormMode({ mode: 'create' })
  }

  const openEditForm = (department: Department, trigger: HTMLButtonElement) => {
    formTriggerRef.current = trigger
    setFormError(null)
    setFormMode({ mode: 'edit', department })
  }

  const currentDepartment = departmentToToggle
  const visibleTotal = result?.total ?? 0

  return (
    <OrganizationLayout
      role={role}
      organizationName={membership.name}
      userFullName={user.full_name}
      onLogout={onLogout}
      onSwitchOrganization={onSwitchOrganization}
    >
      <div className="department-page">
        <PageHeader
          eyebrow="Organization workspace"
          title="Departments"
          description="View and maintain the departments in your organization. Department visibility follows your assigned access scope."
          actions={(
            <>
              <button className="kb-btn kb-btn-secondary" type="button" onClick={handleRefresh} disabled={isLoading || isRefreshing}>
                {isRefreshing ? <><LoaderCircle size={15} className="loading-icon" aria-hidden="true" />Refreshing…</> : <><RefreshCw size={15} aria-hidden="true" />Refresh</>}
              </button>
              {canManage && <button className="kb-btn kb-btn-primary" type="button" onClick={(event) => openCreateForm(event.currentTarget)}>
                <Plus size={16} aria-hidden="true" />Create department
              </button>}
            </>
          )}
        />

        {successMessage && <ErrorNotice tone="success" message={successMessage} onDismiss={() => setSuccessMessage('')} />}

        <section className="department-content" aria-label="Department list">
          <div className="department-list-heading">
            <div>
              <h2>Organization departments</h2>
              <p>{result ? `${visibleTotal.toLocaleString()} ${visibleTotal === 1 ? 'department' : 'departments'} in your access scope` : 'Departments visible in your access scope'}</p>
            </div>
          </div>
          <div className="kb-filters-panel">
            <form className="kb-filters-form" role="search" onSubmit={handleSearch}>
              <div className="kb-filter-search">
                <label className="kb-filter-label" htmlFor="department-search">Search departments</label>
                <div className="department-search-control">
                  <Search size={16} aria-hidden="true" />
                  <input id="department-search" className="kb-control" type="search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Search by department name" />
                </div>
              </div>
              <div className="kb-filter-select-wrap">
                <label className="kb-filter-label" htmlFor="department-status-filter">Status</label>
                <select id="department-status-filter" className="kb-control" value={activeFilter} onChange={(event) => handleFilterChange(event.target.value)}>
                  <option value="">All statuses</option>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
              <div className="kb-filter-actions">
                <button className="kb-btn kb-btn-secondary" type="submit" disabled={isLoading}>
                  <Search size={15} aria-hidden="true" />Search
                </button>
              </div>
            </form>
          </div>

          {isLoading && !result ? (
            <div className="department-loading" role="status" aria-label="Loading departments" aria-busy="true">
              <LoaderCircle size={20} className="loading-icon" aria-hidden="true" /><span>Loading departments…</span>
            </div>
          ) : error ? (
            <ErrorNotice message={error.message} onRetry={error.forbidden ? undefined : handleRefresh} />
          ) : result && result.items.length === 0 ? (
            <EmptyState
              icon={<Building2 size={20} />}
              title={search || activeFilter ? 'No matching departments' : 'No departments yet'}
              description={search || activeFilter
                ? 'Try a different search term or status filter.'
                : role === 'Manager'
                  ? 'No department is available in your assigned access scope.'
                  : 'Create a department to organize your company workspace.'}
              action={canManage && !search && !activeFilter ? <button className="kb-btn kb-btn-primary" type="button" onClick={(event) => openCreateForm(event.currentTarget)}><Plus size={15} aria-hidden="true" />Create department</button> : undefined}
            />
          ) : result ? (
            <div className="department-table-card">
              {isLoading && <p className="department-updating" role="status">Updating department list…</p>}
              <div className="department-table-region" role="region" aria-label="Departments table" tabIndex={0}>
                <table className="department-table">
                  <caption className="kb-visually-hidden">Departments in {membership.name}</caption>
                  <thead><tr><th scope="col">Department</th><th scope="col">Description</th><th scope="col">Status</th><th scope="col">Last updated</th><th scope="col"><span className="kb-visually-hidden">Actions</span></th></tr></thead>
                  <tbody>
                    {result.items.map((department) => (
                      <tr key={department.id}>
                        <td data-label="Department"><span className="department-name">{department.name}</span></td>
                        <td data-label="Description"><span className="department-description">{department.description || '—'}</span></td>
                        <td data-label="Status"><StatusBadge label={department.is_active ? 'Active' : 'Inactive'} tone={department.is_active ? 'success' : 'neutral'} /></td>
                        <td data-label="Last updated"><time dateTime={department.updated_at}>{new Date(department.updated_at).toLocaleDateString()}</time></td>
                        <td data-label="Actions">
                          <div className="kb-row-actions">
                            <button className="kb-btn kb-btn-ghost kb-btn-sm" type="button" onClick={(event) => openDetails(department.id, event.currentTarget)} aria-label={`View ${department.name} details`}><Eye size={15} aria-hidden="true" /><span>View</span></button>
                            {canManage && <>
                              <button className="kb-btn kb-btn-ghost kb-btn-sm" type="button" onClick={(event) => openEditForm(department, event.currentTarget)} aria-label={`Edit ${department.name}`}><Pencil size={15} aria-hidden="true" /><span>Edit</span></button>
                              <button className="kb-btn kb-btn-ghost kb-btn-sm" type="button" onClick={() => { setToggleError(null); setDepartmentToToggle(department) }} aria-label={`${department.is_active ? 'Deactivate' : 'Activate'} ${department.name}`}>
                                {department.is_active ? <ToggleLeft size={15} aria-hidden="true" /> : <ToggleRight size={15} aria-hidden="true" />}
                                <span>{department.is_active ? 'Deactivate' : 'Activate'}</span>
                              </button>
                            </>}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination page={result.page} pageSize={result.page_size} total={result.total} disabled={isLoading} itemLabel="departments" onPageChange={(nextPage) => { setPage(nextPage); setIsLoading(true); setError(null) }} />
              <p className="department-delete-note">Departments cannot be deleted through the current workspace API. Deactivate a department to prevent new members from being assigned to it.</p>
            </div>
          ) : null}
        </section>
      </div>

      {formMode && <DepartmentForm
        key={formMode.mode === 'create' ? 'create' : `edit-${formMode.department.id}`}
        mode={formMode.mode}
        department={formMode.mode === 'edit' ? formMode.department : undefined}
        isPending={formPending}
        errorMessage={formError}
        onCancel={closeForm}
        onSubmit={handleFormSubmit}
      />}

      {detailsId && <dialog
        ref={detailsDialogRef}
        className="kb-dialog department-dialog"
        aria-labelledby="department-details-title"
        onCancel={(event) => { event.preventDefault(); closeDetails() }}
      >
        <div className="department-form">
          <div className="kb-dialog-header">
            <h2 id="department-details-title" className="kb-dialog-title">Department details</h2>
            <button className="kb-dialog-close" type="button" onClick={closeDetails} aria-label="Close details">×</button>
          </div>
          {detailsLoading ? <div className="department-loading" role="status"><LoaderCircle size={18} className="loading-icon" aria-hidden="true" />Loading details…</div> : detailsError ? <ErrorNotice message={detailsError} onRetry={retryDetails} /> : details ? (
            <dl className="department-detail-list">
              <div><dt>Name</dt><dd>{details.name}</dd></div>
              <div><dt>Description</dt><dd>{details.description || 'No description provided'}</dd></div>
              <div><dt>Status</dt><dd><StatusBadge label={details.is_active ? 'Active' : 'Inactive'} tone={details.is_active ? 'success' : 'neutral'} /></dd></div>
              <div><dt>Created</dt><dd><time dateTime={details.created_at}>{new Date(details.created_at).toLocaleString()}</time></dd></div>
              <div><dt>Last updated</dt><dd><time dateTime={details.updated_at}>{new Date(details.updated_at).toLocaleString()}</time></dd></div>
            </dl>
          ) : null}
          <div className="kb-dialog-actions"><button className="kb-btn kb-btn-secondary" type="button" onClick={closeDetails}>Close</button></div>
        </div>
      </dialog>}

      <ConfirmDialog
        open={Boolean(currentDepartment)}
        title={`${currentDepartment?.is_active ? 'Deactivate' : 'Activate'} department?`}
        description={currentDepartment?.is_active
          ? `Deactivate ${currentDepartment?.name}? It will no longer accept new members or invitations. Existing memberships are not removed.`
          : `Reactivate ${currentDepartment?.name}? It can then be selected for new member assignments.`}
        confirmLabel={currentDepartment?.is_active ? 'Deactivate department' : 'Activate department'}
        tone={currentDepartment?.is_active ? 'danger' : 'primary'}
        isPending={togglePending}
        errorMessage={toggleError}
        onConfirm={handleToggleStatus}
        onCancel={() => { if (!togglePending) { setDepartmentToToggle(null); setToggleError(null) } }}
      />
    </OrganizationLayout>
  )
}

export default DepartmentManagementPage