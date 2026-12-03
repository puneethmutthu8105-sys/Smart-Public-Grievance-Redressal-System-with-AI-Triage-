/**
 * DuplicateWarning
 * Shown on the SubmitComplaintPage and TicketDetailPage when
 * the backend has detected that this ticket is likely a duplicate
 * of an existing complaint.
 *
 * Props:
 *   parentTicketNumber – ticket_number of the parent complaint
 *   parentId           – numeric ID (used for the detail page link)
 *   similarityScore    – 0–1 float (optional, shown as %)
 *   affectedCount      – how many citizens have reported the same issue
 *   onDismiss          – optional close callback
 *   compact            – render a smaller inline banner (default: full card)
 */
import { AlertCircle, ChevronRight, Users, ExternalLink } from 'lucide-react'
import { Link } from 'react-router-dom'

interface Props {
  parentTicketNumber: string
  parentId?: number
  similarityScore?: number
  affectedCount?: number
  onDismiss?: () => void
  compact?: boolean
}

export default function DuplicateWarning({
  parentTicketNumber,
  parentId,
  similarityScore,
  affectedCount,
  onDismiss,
  compact = false,
}: Props) {
  const pct = similarityScore != null ? Math.round(similarityScore * 100) : null

  if (compact) {
    return (
      <div className="flex items-center gap-2 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 text-sm text-amber-800">
        <AlertCircle className="w-4 h-4 flex-shrink-0" />
        <span className="flex-1">
          Possible duplicate of{' '}
          {parentId ? (
            <Link
              to={`/tickets/${parentId}`}
              className="font-mono font-semibold hover:underline inline-flex items-center gap-0.5"
            >
              {parentTicketNumber}
              <ExternalLink className="w-3 h-3" />
            </Link>
          ) : (
            <span className="font-mono font-semibold">{parentTicketNumber}</span>
          )}
          {pct != null && (
            <span className="ml-1 text-amber-600">({pct}% similar)</span>
          )}
        </span>
        {onDismiss && (
          <button
            onClick={onDismiss}
            className="text-amber-500 hover:text-amber-700 ml-1"
            aria-label="Dismiss warning"
          >
            ×
          </button>
        )}
      </div>
    )
  }

  // Full card version
  return (
    <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
      {/* Header */}
      <div className="flex items-start gap-3 mb-3">
        <div className="w-9 h-9 rounded-xl bg-amber-100 flex items-center justify-center flex-shrink-0">
          <AlertCircle className="w-5 h-5 text-amber-600" />
        </div>
        <div>
          <h4 className="font-semibold text-amber-900">Likely Duplicate Detected</h4>
          <p className="text-sm text-amber-700 mt-0.5">
            A very similar complaint was already reported in your area.
            Your report has been linked to it and your concern has been registered.
          </p>
        </div>
        {onDismiss && (
          <button
            onClick={onDismiss}
            className="text-amber-400 hover:text-amber-600 p-0.5 ml-auto"
            aria-label="Dismiss"
          >
            ×
          </button>
        )}
      </div>

      {/* Stats row */}
      <div className="flex flex-wrap gap-3 text-sm mb-3">
        {pct != null && (
          <div className="flex items-center gap-1.5 bg-white border border-amber-200 rounded-lg px-3 py-1.5">
            <div
              className="w-2 h-2 rounded-full"
              style={{
                backgroundColor: pct >= 80 ? '#ef4444' : pct >= 60 ? '#f97316' : '#f59e0b',
              }}
            />
            <span className="text-amber-800">
              <span className="font-semibold">{pct}%</span> similarity
            </span>
          </div>
        )}
        {affectedCount != null && affectedCount > 1 && (
          <div className="flex items-center gap-1.5 bg-white border border-amber-200 rounded-lg px-3 py-1.5 text-amber-800">
            <Users className="w-3.5 h-3.5" />
            <span>
              <span className="font-semibold">{affectedCount}</span> citizens affected
            </span>
          </div>
        )}
      </div>

      {/* Link to parent */}
      {parentId ? (
        <Link
          to={`/tickets/${parentId}`}
          className="flex items-center justify-between bg-white border border-amber-200 rounded-xl px-4 py-3 hover:border-amber-400 transition-colors group"
        >
          <div>
            <p className="text-xs text-amber-600 mb-0.5">Parent Complaint</p>
            <p className="font-mono font-semibold text-amber-900">{parentTicketNumber}</p>
          </div>
          <ChevronRight className="w-4 h-4 text-amber-400 group-hover:text-amber-600 transition-colors" />
        </Link>
      ) : (
        <div className="bg-white border border-amber-200 rounded-xl px-4 py-3">
          <p className="text-xs text-amber-600 mb-0.5">Parent Complaint</p>
          <p className="font-mono font-semibold text-amber-900">{parentTicketNumber}</p>
        </div>
      )}

      <p className="text-xs text-amber-600 mt-3">
        You will receive updates as the original complaint progresses. No separate ticket was created.
      </p>
    </div>
  )
}
