// Shared expiry helpers so the upload form, tracker and document views all
// agree on the green / amber / red rules:
//   red   → already expired
//   amber → expires within the 30-day reminder window
//   green → more than 30 days left
export const EXPIRING_WINDOW_DAYS = 30

/** Whole days from today until an ISO date string (YYYY-MM-DD). */
export function daysUntilDate(value) {
  if (!value) return null
  const target = new Date(`${value}T00:00:00`)
  if (Number.isNaN(target.getTime())) return null
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return Math.round((target - today) / 86_400_000)
}

/** 'red' | 'amber' | 'green' for an ISO date string or a days count. */
export function expiryTone(value) {
  const days = typeof value === 'number' ? value : daysUntilDate(value)
  if (days === null || days === undefined) return 'green'
  if (days < 0) return 'red'
  if (days <= EXPIRING_WINDOW_DAYS) return 'amber'
  return 'green'
}

/** Human-readable one-liner used under the date picker. */
export function expiryLabel(value) {
  const days = typeof value === 'number' ? value : daysUntilDate(value)
  if (days === null || days === undefined) return 'We will alert you before this date.'
  if (days < 0) return `This date passed ${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'} ago.`
  if (days === 0) return 'Expires today.'
  if (days === 1) return 'Expires tomorrow.'
  return `Expires in ${days} day${days === 1 ? '' : 's'}.`
}
