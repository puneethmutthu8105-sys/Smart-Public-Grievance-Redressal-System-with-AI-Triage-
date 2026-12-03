/**
 * AuditChainPage
 * Shows the full append-only audit event log for a single ticket,
 * with SHA-256 hash chain verification status.
 *
 * Features:
 *   - Per-event hash display (truncated)
 *   - Chain integrity banner (green = valid, red = tampered)
 *   - Actor, role, IP, before/after values for every event
 *   - Expandable metadata panel for AI decisions
 *   - Full chain verify call against the backend
 */
import { useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  Shield, ShieldCheck, ShieldAlert, ChevronDown, ChevronUp,
  Loader2, ChevronLeft, Hash, User, Globe, Clock,
} from 'lucide-react'
import api from '@/services/api'
import type { TicketEvent } from '@/services/types'
import { formatDate } from '@/utils/format'
import Navbar from '@/components/common/Navbar'

// ── Types ──────────────────────────────────────────────────────────────────────

interface AuditVerifyResult {
  ticket_id: number
  total_events: number
  valid: boolean
  first_broken_event_id?: number | null
  message: string
}

// ── Action label map ───────────────────────────────────────────────────────────

const ACTION_META: Record<string, { label: string; icon: string; colorClass: string }> = {
  submitted:                 { label: 'Ticket submitted',           icon: '📝', colorClass: 'bg-blue-500' },
  ai_classified:             { label: 'AI classification',          icon: '🤖', colorClass: 'bg-purple-500' },
  status_changed:            { label: 'Status changed',             icon: '🔄', colorClass: 'bg-yellow-500' },
  officer_assigned:          { label: 'Officer assigned',           icon: '👤', colorClass: 'bg-indigo-500' },
  resolution_photo_uploaded: { label: 'After-photo uploaded',       icon: '📷', colorClass: 'bg-teal-500' },
  ai_resolution_verified:    { label: 'AI resolution check',        icon: '✅', colorClass: 'bg-green-500' },
  citizen_verified:          { label: 'Citizen confirmed',          icon: '🙌', colorClass: 'bg-green-600' },
  citizen_rejected:          { label: 'Citizen rejected',           icon: '❌', colorClass: 'bg-red-500' },
  manually_merged:           { label: 'Merged (manual)',            icon: '🔗', colorClass: 'bg-orange-500' },
  manually_unmerged:         { label: 'Unmerged (manual)',          icon: '🔓', colorClass: 'bg-orange-400' },
  marked_duplicate:          { label: 'Auto-duplicate detected',    icon: '🔁', colorClass: 'bg-orange-500' },
  duplicate_linked:          { label: 'Duplicate linked',           icon: '🔗', colorClass: 'bg-amber-500' },
  ai_overridden:             { label: 'AI decision overridden',     icon: '⚙️', colorClass: 'bg-red-400' },
  reclassify_requested:      { label: 'Reclassification requested', icon: '🔀', colorClass: 'bg-purple-400' },
  sla_breached:              { label: 'SLA deadline breached',      icon: '⚠️', colorClass: 'bg-red-600' },
}

// ── Components ─────────────────────────────────────────────────────────────────

function EventRow({
  event,
  index,
  isBroken,
}: {
  event: TicketEvent
  index: number
  isBroken: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  const meta = ACTION_META[event.action] ?? {
    label: event.action.replace(/_/g, ' '),
    icon: '⚡',
    colorClass: 'bg-gray-500',
  }

  const hasMetadata = event.metadata_ && Object.keys(event.metadata_).length > 0

  return (
    <div className={`border rounded-xl overflow-hidden transition-colors ${isBroken ? 'border-red-300 bg-red-50' : 'border-gray-200 bg-white'}`}>
      {/* Main row */}
      <div className="flex items-start gap-3 p-3">
        {/* Index + icon */}
        <div className="flex-shrink-0 flex flex-col items-center gap-1">
          <div className={`w-8 h-8 rounded-lg ${meta.colorClass} flex items-center justify-center text-sm`}>
            {meta.icon}
          </div>
          <span className="text-xs text-gray-300 font-mono">{String(index + 1).padStart(2, '0')}</span>
        </div>

        {/* Content */}
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <p className="font-medium text-gray-800 text-sm">{meta.label}</p>
            <div className="flex items-center gap-1 flex-shrink-0">
              {isBroken ? (
                <ShieldAlert className="w-4 h-4 text-red-500" aria-label="Hash chain broken at this event" />
              ) : event.event_hash ? (
                <ShieldCheck className="w-3.5 h-3.5 text-green-500" aria-label="Hash verified" />
              ) : (
                <Shield className="w-3.5 h-3.5 text-gray-300" aria-label="No hash" />
              )}
              {hasMetadata && (
                <button
                  onClick={() => setExpanded((v) => !v)}
                  className="text-gray-400 hover:text-gray-600 p-0.5"
                  aria-label={expanded ? 'Collapse metadata' : 'Expand metadata'}
                >
                  {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
              )}
            </div>
          </div>

          {/* Timestamp + actor */}
          <div className="flex flex-wrap gap-3 mt-1 text-xs text-gray-400">
            <span className="flex items-center gap-0.5">
              <Clock className="w-3 h-3" />
              {formatDate(event.created_at)}
            </span>
            {event.actor_name && (
              <span className="flex items-center gap-0.5">
                <User className="w-3 h-3" />
                {event.actor_name}
                {event.actor_role && ` (${event.actor_role})`}
              </span>
            )}
            {event.ip_address && (
              <span className="flex items-center gap-0.5">
                <Globe className="w-3 h-3" />
                {event.ip_address}
              </span>
            )}
          </div>

          {/* Value change */}
          {(event.old_value || event.new_value) && (
            <div className="flex items-center gap-1 mt-1 flex-wrap text-xs">
              {event.old_value && (
                <span className="bg-red-50 text-red-700 px-1.5 py-0.5 rounded line-through max-w-xs truncate">
                  {event.old_value.length > 80 ? event.old_value.slice(0, 80) + '…' : event.old_value}
                </span>
              )}
              {event.old_value && event.new_value && (
                <span className="text-gray-400">→</span>
              )}
              {event.new_value && (
                <span className="bg-green-50 text-green-700 px-1.5 py-0.5 rounded max-w-xs truncate">
                  {event.new_value.length > 80 ? event.new_value.slice(0, 80) + '…' : event.new_value}
                </span>
              )}
            </div>
          )}

          {/* Hash fingerprint */}
          {event.event_hash && (
            <p className="text-xs text-gray-300 font-mono mt-1 flex items-center gap-1">
              <Hash className="w-3 h-3" />
              {event.event_hash.slice(0, 24)}…
              {event.prev_hash && (
                <span className="text-gray-200">← {event.prev_hash.slice(0, 12)}…</span>
              )}
            </p>
          )}
        </div>
      </div>

      {/* Expandable metadata */}
      {expanded && hasMetadata && (
        <div className="border-t border-gray-100 bg-gray-50 p-3">
          <p className="text-xs text-gray-400 mb-1.5">Raw Metadata</p>
          <pre className="text-xs text-gray-700 overflow-x-auto font-mono leading-relaxed whitespace-pre-wrap break-all">
            {JSON.stringify(event.metadata_, null, 2)}
          </pre>
        </div>
      )}
    </div>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function AuditChainPage() {
  const { ticketId } = useParams<{ ticketId: string }>()

  const { data: auditResult, isLoading: auditLoading, refetch: reVerify } = useQuery<AuditVerifyResult>({
    queryKey: ['audit', ticketId],
    queryFn: () => api.get(`/tickets/${ticketId}/audit`).then((r) => r.data),
    enabled: !!ticketId,
  })

  const { data: events = [], isLoading: eventsLoading } = useQuery<TicketEvent[]>({
    queryKey: ['ticket-events', ticketId],
    queryFn: () => api.get(`/tickets/${ticketId}/events`).then((r) => r.data),
    enabled: !!ticketId,
  })

  const isLoading = auditLoading || eventsLoading
  const brokenEventId = auditResult?.first_broken_event_id

  if (isLoading) {
    return (
      <div className="min-h-screen bg-gray-50">
        <Navbar />
        <div className="flex items-center justify-center h-64">
          <Loader2 className="w-8 h-8 text-primary-500 animate-spin" />
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <Navbar />
      <div className="max-w-3xl mx-auto px-4 py-6 space-y-4">

        {/* Back link */}
        <Link
          to={`/officer/ticket/${ticketId}`}
          className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700"
        >
          <ChevronLeft className="w-4 h-4" />
          Back to Ticket
        </Link>

        {/* Header */}
        <div className="card">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2">
                <Shield className="w-5 h-5 text-gray-500" />
                Audit Chain
              </h1>
              <p className="text-sm text-gray-500 mt-0.5">
                Ticket #{ticketId} · {auditResult?.total_events ?? events.length} events
              </p>
            </div>

            <button
              onClick={() => reVerify()}
              className="btn-secondary text-sm"
            >
              Re-verify
            </button>
          </div>

          {/* Chain integrity banner */}
          {auditResult && (
            <div className={`mt-4 rounded-xl p-3 flex items-start gap-3 ${
              auditResult.valid
                ? 'bg-green-50 border border-green-200'
                : 'bg-red-50 border border-red-200'
            }`}>
              {auditResult.valid ? (
                <ShieldCheck className="w-5 h-5 text-green-600 flex-shrink-0 mt-0.5" />
              ) : (
                <ShieldAlert className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
              )}
              <div>
                <p className={`font-semibold text-sm ${auditResult.valid ? 'text-green-800' : 'text-red-800'}`}>
                  {auditResult.valid ? 'Chain Integrity Verified' : 'Chain Integrity Broken'}
                </p>
                <p className="text-xs text-gray-600 mt-0.5">{auditResult.message}</p>
                {!auditResult.valid && auditResult.first_broken_event_id && (
                  <p className="text-xs text-red-700 mt-0.5 font-medium">
                    First broken event ID: {auditResult.first_broken_event_id}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Legend */}
        <div className="flex flex-wrap gap-3 text-xs text-gray-500">
          <span className="flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5 text-green-500" /> Hash verified
          </span>
          <span className="flex items-center gap-1">
            <ShieldAlert className="w-3.5 h-3.5 text-red-500" /> Hash broken
          </span>
          <span className="flex items-center gap-1">
            <Shield className="w-3.5 h-3.5 text-gray-300" /> No hash (seeded data)
          </span>
          <span className="flex items-center gap-1">
            <ChevronDown className="w-3.5 h-3.5 text-gray-400" /> Expand AI metadata
          </span>
        </div>

        {/* Event list */}
        {events.length === 0 && (
          <div className="card text-center py-12 text-gray-400">
            No audit events found for this ticket.
          </div>
        )}

        <div className="space-y-2">
          {/* Vertical connector line */}
          <div className="relative">
            <div className="absolute left-7 top-8 bottom-8 w-0.5 bg-gray-200 z-0" />
            <div className="space-y-2 relative z-10">
              {events.map((ev, i) => (
                <EventRow
                  key={ev.id}
                  event={ev}
                  index={i}
                  isBroken={brokenEventId === ev.id}
                />
              ))}
            </div>
          </div>
        </div>

        {/* Footer note */}
        <div className="text-xs text-gray-400 text-center py-2">
          Each event is SHA-256 hashed with the previous event's hash, forming an
          immutable append-only chain. Any post-hoc modification changes the hash and breaks the chain.
        </div>

      </div>
    </div>
  )
}
