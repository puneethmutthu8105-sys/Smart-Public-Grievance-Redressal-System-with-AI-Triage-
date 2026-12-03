import { useState } from 'react'
import type { TicketEvent } from '@/services/types'
import { formatDate } from '@/utils/format'

const ACTION_LABELS: Record<string, { label: string; icon: string; color: string }> = {
  submitted:                 { label: 'Complaint submitted',         icon: '📝', color: 'bg-blue-500' },
  ai_classified:             { label: 'AI classification complete',  icon: '🤖', color: 'bg-purple-500' },
  status_changed:            { label: 'Status updated',              icon: '🔄', color: 'bg-yellow-500' },
  officer_assigned:          { label: 'Officer assigned',            icon: '👤', color: 'bg-indigo-500' },
  work_log_entry:            { label: 'Work update',                 icon: '🔧', color: 'bg-blue-600' },
  resolution_photo_uploaded: { label: 'Resolution photo uploaded',   icon: '📷', color: 'bg-teal-500' },
  ai_resolution_verified:    { label: 'AI verified resolution',      icon: '✅', color: 'bg-green-500' },
  citizen_verified:          { label: 'Citizen confirmed resolved',  icon: '🙌', color: 'bg-green-600' },
  citizen_rejected:          { label: 'Citizen rejected resolution', icon: '❌', color: 'bg-red-500' },
  manually_merged:           { label: 'Merged as duplicate',         icon: '🔗', color: 'bg-orange-500' },
  manually_unmerged:         { label: 'Unmerged from duplicate',     icon: '🔓', color: 'bg-orange-400' },
  marked_duplicate:          { label: 'Auto-detected as duplicate',  icon: '🔁', color: 'bg-orange-500' },
  duplicate_linked:          { label: 'Duplicate linked',            icon: '🔗', color: 'bg-amber-500' },
  ai_overridden:             { label: 'AI decision overridden',      icon: '⚙️', color: 'bg-red-400' },
  reclassify_requested:      { label: 'Reclassification requested',  icon: '🔀', color: 'bg-purple-400' },
  sla_breached:              { label: 'SLA deadline breached',       icon: '⚠️', color: 'bg-red-600' },
}

interface Props {
  events: TicketEvent[]
  showRaw?: boolean    // show hash fingerprint (officer/admin only)
}

export default function TicketTimeline({ events, showRaw = false }: Props) {
  // Allow expanding the note on work_log_entry events
  const [expanded, setExpanded] = useState<Set<number>>(new Set())
  const toggle = (id: number) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })

  if (events.length === 0) {
    return (
      <p className="text-sm text-gray-400 text-center py-4">No events yet.</p>
    )
  }

  return (
    <div className="relative">
      {/* Vertical connecting line */}
      <div className="absolute left-4 top-2 bottom-2 w-0.5 bg-gray-200" />

      <div className="space-y-4">
        {events.map((event) => {
          const meta = ACTION_LABELS[event.action] ?? {
            label: event.action.replace(/_/g, ' '),
            icon: '⚡',
            color: 'bg-gray-500',
          }

          // Extract metadata for work_log_entry
          const wl = event.action === 'work_log_entry' && event.metadata_
            ? (event.metadata_ as { step?: string; note?: string; completion_pct?: number | null })
            : null

          const isExpanded = expanded.has(event.id)

          return (
            <div key={event.id} className="flex gap-3 relative pl-10">
              {/* Timeline dot */}
              <div
                className={`absolute left-1.5 w-5 h-5 rounded-full ${meta.color} flex items-center justify-center text-xs flex-shrink-0 shadow-sm`}
              >
                <span className="leading-none">{meta.icon}</span>
              </div>

              {/* Content card */}
              <div className={`flex-1 min-w-0 pb-1 ${wl ? 'rounded-xl border border-blue-100 bg-blue-50 p-3' : ''}`}>
                {/* ── Work log entry — rich card ── */}
                {wl ? (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-blue-800">
                          {wl.step || event.new_value || 'Work Update'}
                        </p>
                        <p className="text-xs text-gray-400 mt-0.5">{formatDate(event.created_at)}</p>
                        {event.actor_name && (
                          <p className="text-xs text-gray-500">
                            by {event.actor_name}{event.actor_role ? ` (${event.actor_role})` : ''}
                          </p>
                        )}
                      </div>
                      {wl.completion_pct != null && (
                        <span className={`text-xs font-bold px-2 py-1 rounded-lg flex-shrink-0 ${
                          wl.completion_pct === 100
                            ? 'bg-green-100 text-green-700'
                            : wl.completion_pct >= 50
                            ? 'bg-blue-100 text-blue-700'
                            : 'bg-yellow-100 text-yellow-700'
                        }`}>
                          {wl.completion_pct}%
                        </span>
                      )}
                    </div>

                    {/* Completion bar */}
                    {wl.completion_pct != null && (
                      <div className="mt-2 h-1.5 bg-blue-200 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            wl.completion_pct === 100 ? 'bg-green-500' :
                            wl.completion_pct >= 50 ? 'bg-blue-500' : 'bg-yellow-400'
                          }`}
                          style={{ width: `${wl.completion_pct}%` }}
                        />
                      </div>
                    )}

                    {/* Note — truncated with expand toggle */}
                    {wl.note && (
                      <div className="mt-2">
                        <p className={`text-sm text-gray-700 leading-relaxed ${!isExpanded && wl.note.length > 120 ? 'line-clamp-2' : ''}`}>
                          {wl.note}
                        </p>
                        {wl.note.length > 120 && (
                          <button
                            onClick={() => toggle(event.id)}
                            className="text-xs text-blue-600 hover:underline mt-0.5"
                          >
                            {isExpanded ? 'Show less' : 'Show more'}
                          </button>
                        )}
                      </div>
                    )}

                    {showRaw && event.event_hash && (
                      <p className="text-xs text-gray-300 font-mono mt-1.5 truncate">
                        🔐 {event.event_hash.slice(0, 16)}…
                      </p>
                    )}
                  </>
                ) : (
                  /* ── Standard event ── */
                  <>
                    <p className="text-sm font-medium text-gray-800">{meta.label}</p>
                    <p className="text-xs text-gray-400">{formatDate(event.created_at)}</p>

                    {event.actor_name && (
                      <p className="text-xs text-gray-500 mt-0.5">
                        by {event.actor_name}
                        {event.actor_role && ` (${event.actor_role})`}
                      </p>
                    )}

                    {/* Before → after value */}
                    {(event.old_value || event.new_value) && (
                      <div className="mt-1 flex items-center gap-1 text-xs flex-wrap">
                        {event.old_value && (
                          <span className="bg-red-50 text-red-700 px-1.5 py-0.5 rounded line-through">
                            {event.old_value.length > 60 ? event.old_value.slice(0, 60) + '…' : event.old_value}
                          </span>
                        )}
                        {event.old_value && event.new_value && <span className="text-gray-400">→</span>}
                        {event.new_value && (
                          <span className="bg-green-50 text-green-700 px-1.5 py-0.5 rounded">
                            {event.new_value.length > 60 ? event.new_value.slice(0, 60) + '…' : event.new_value}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Inline note from metadata (status change notes) */}
                    {typeof event.metadata_?.note === 'string' && event.metadata_.note && (
                      <p className="text-xs text-gray-500 mt-1 italic">
                        Note: {event.metadata_.note}
                      </p>
                    )}

                    {showRaw && event.event_hash && (
                      <p className="text-xs text-gray-300 font-mono mt-1 truncate">
                        🔐 {event.event_hash.slice(0, 16)}…
                      </p>
                    )}
                  </>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
