import { AlertCircle, CheckCircle2, Clock3, Info, XCircle } from 'lucide-react'
import './ui.css'

export type StatusTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral'

type StatusBadgeProps = {
  label: string
  tone?: StatusTone
}

function renderIcon(tone: StatusTone) {
  switch (tone) {
    case 'success':
      return <CheckCircle2 size={13} aria-hidden="true" />
    case 'warning':
      return <Clock3 size={13} aria-hidden="true" />
    case 'danger':
      return <XCircle size={13} aria-hidden="true" />
    case 'info':
      return <Info size={13} aria-hidden="true" />
    case 'neutral':
      return <AlertCircle size={13} aria-hidden="true" />
  }
}

export function StatusBadge({ label, tone = 'neutral' }: StatusBadgeProps) {
  return (
    <span className={`kb-badge kb-badge-${tone}`}>
      {renderIcon(tone)}
      <span>{label}</span>
    </span>
  )
}
