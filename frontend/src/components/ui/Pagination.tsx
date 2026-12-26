import { ChevronLeft, ChevronRight } from 'lucide-react'
import './ui.css'

type PaginationProps = {
  page: number
  pageSize: number
  total: number
  disabled?: boolean
  itemLabel?: string
  onPageChange: (nextPage: number) => void
}

export function Pagination({
  page,
  pageSize,
  total,
  disabled = false,
  itemLabel = 'results',
  onPageChange,
}: PaginationProps) {
  if (total === 0) return null

  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const start = (page - 1) * pageSize + 1
  const end = Math.min(total, page * pageSize)

  return (
    <nav className="kb-pagination" aria-label={`${itemLabel} pagination`}>
      <p className="kb-pagination-summary">
        Showing {start}–{end} of {total.toLocaleString('en-US')} {itemLabel}
      </p>
      <div className="kb-pagination-controls">
        <button
          type="button"
          className="kb-btn kb-btn-secondary kb-btn-sm"
          onClick={() => onPageChange(page - 1)}
          disabled={disabled || page <= 1}
        >
          <ChevronLeft size={15} aria-hidden="true" />
          <span>Previous</span>
        </button>
        <span className="kb-pagination-page">
          Page {page} of {totalPages}
        </span>
        <button
          type="button"
          className="kb-btn kb-btn-secondary kb-btn-sm"
          onClick={() => onPageChange(page + 1)}
          disabled={disabled || page >= totalPages}
        >
          <span>Next</span>
          <ChevronRight size={15} aria-hidden="true" />
        </button>
      </div>
    </nav>
  )
}
