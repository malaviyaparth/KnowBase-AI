export function formatDashboardDate(value: string): string {
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return '—'
  return new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' }).format(parsed)
}

export function formatDashboardCount(value: number | null): string {
  return value === null ? '—' : value.toLocaleString('en-US')
}
