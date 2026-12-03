import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'
import { formatDistanceToNow, format } from 'date-fns'
import type { Priority, TicketStatus } from '@/services/types'

/** Tailwind class merge utility */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** Priority → badge CSS class */
export function priorityBadge(p?: Priority | string): string {
  switch (p) {
    case 'Critical': return 'badge-critical'
    case 'High':     return 'badge-high'
    case 'Medium':   return 'badge-medium'
    case 'Low':      return 'badge-low'
    default:         return 'bg-gray-100 text-gray-700 text-xs font-medium px-2 py-0.5 rounded-full'
  }
}

/** Priority → map marker color */
export function priorityColor(p?: string): string {
  switch (p) {
    case 'Critical': return '#dc2626'
    case 'High':     return '#ea580c'
    case 'Medium':   return '#ca8a04'
    case 'Low':      return '#16a34a'
    default:         return '#6b7280'
  }
}

/** Status → pill color */
export function statusColor(s?: TicketStatus | string): string {
  switch (s) {
    case 'Submitted':   return 'bg-blue-100 text-blue-800'
    case 'Triaged':     return 'bg-purple-100 text-purple-800'
    case 'Assigned':    return 'bg-indigo-100 text-indigo-800'
    case 'In Progress': return 'bg-yellow-100 text-yellow-800'
    case 'Resolved':    return 'bg-green-100 text-green-800'
    case 'Verified':    return 'bg-teal-100 text-teal-800'
    case 'Closed':      return 'bg-gray-100 text-gray-700'
    case 'Reopened':    return 'bg-red-100 text-red-700'
    default:            return 'bg-gray-100 text-gray-700'
  }
}

function parseApiDate(dateStr: string): Date {
  const hasTimezone = /(?:Z|[+-]\d{2}(?::?\d{2})?)$/i.test(dateStr)
  return new Date(hasTimezone ? dateStr : `${dateStr}Z`)
}

export function relativeTime(dateStr: string): string {
  const date = parseApiDate(dateStr)
  return Number.isNaN(date.getTime())
    ? dateStr
    : formatDistanceToNow(date, { addSuffix: true })
}

export function formatDate(dateStr: string, fmt = 'dd MMM yyyy, HH:mm'): string {
  const date = parseApiDate(dateStr)
  return Number.isNaN(date.getTime()) ? dateStr : format(date, fmt)
}
