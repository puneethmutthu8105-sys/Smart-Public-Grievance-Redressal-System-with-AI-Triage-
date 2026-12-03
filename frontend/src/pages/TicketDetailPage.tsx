/**
 * TicketDetailPage
 * Full ticket view for officers and admins.
 *
 * Sections:
 *   1. Header – ticket metadata, priority, status badges
 *   2. AI Classification Card – urgency, sentiment, reasoning, override button
 *   3. Duplicate Warning – shown when ticket is a duplicate
 *   4. Evidence Photos – before/after with GPS watermark overlay + mini-map hint
 *   5. Resolution Verification Panel – officer after-photo upload + citizen confirm
 *   6. Status Update Panel – officer/admin quick-status control
 *   7. Audit Timeline – timestamped events with hash chain
 *
 * Live updates via WebSocket (subscribed to this ticket's room).
 */
import { useEffect } from 'react'
import { useParams, Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Camera, Loader2, MapPin, Users, ExternalLink,
  ChevronLeft, AlertTriangle, Hash,
} from 'lucide-react'
import api from '@/services/api'
import type { Ticket, TicketEvent, TicketMedia } from '@/services/types'
import { priorityBadge, statusColor, formatDate } from '@/utils/format'
import Navbar from '@/components/common/Navbar'
import TicketTimeline from '@/components/citizen/TicketTimeline'
import AIClassificationCard from '@/components/admin/AIClassificationCard'
import DuplicateWarning from '@/components/citizen/DuplicateWarning'
import ResolutionVerificationPanel from '@/components/citizen/ResolutionVerificationPanel'
import OfficerActionPanel from '@/components/officer/OfficerActionPanel'
import { useAuthStore } from '@/store/authStore'
import { wsClient } from '@/services/websocket'

// ── Full ticket type (extends base with relations) ────────────────────────────

interface TicketFull extends Ticket {
  events: TicketEvent[]
  ai_classification: Record<string, unknown> | null
  ai_override: boolean
  parent_ticket_id?: number
  parent_ticket_number?: string
  resolution_confidence?: number
  assigned_officer?: { id: number; full_name: string; email: string } | null
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function numberValue(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined
}

function booleanValue(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function TicketDetailPage() {
  const { ticketId } = useParams<{ ticketId: string }>()
  const user  = useAuthStore((s) => s.user)
  const qc    = useQueryClient()

  // ── Data fetching ──────────────────────────────────────────────────────────

  const { data: ticket, isLoading } = useQuery<TicketFull>({
    queryKey: ['ticket', ticketId],
    queryFn: () => api.get(`/tickets/${ticketId}`).then((r) => r.data),
    enabled: !!ticketId,
    refetchInterval: 60_000,
  })

  const { data: media = [] } = useQuery<TicketMedia[]>({
    queryKey: ['ticket-media', ticketId],
    queryFn: () => api.get(`/tickets/${ticketId}/media`).then((r) => r.data),
    enabled: !!ticketId,
  })

  // Live WS updates
  useEffect(() => {
    if (!ticketId) return
    const id = Number(ticketId)
    wsClient.subscribeTicket(id)

    const handler = (msg: Record<string, unknown>) => {
      const types = ['status_changed', 'resolution_verified', 'citizen_verified', 'ticket_triaged', 'work_log_entry']
      if (typeof msg.type === 'string' && types.includes(msg.type)) {
        qc.invalidateQueries({ queryKey: ['ticket', ticketId] })
        qc.invalidateQueries({ queryKey: ['ticket-media', ticketId] })
      }
    }
    wsClient.on('ticket_update', handler)
    return () => {
      wsClient.off('ticket_update', handler)
      wsClient.unsubscribeTicket(id)
    }
  }, [ticketId, qc])

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['ticket', ticketId] })
    qc.invalidateQueries({ queryKey: ['ticket-media', ticketId] })
  }

  // ── Loading ────────────────────────────────────────────────────────────────

  if (isLoading || !ticket) {
    return (
      <div className="min-h-screen bg-gray-50">
        <Navbar />
        <div className="flex items-center justify-center h-64">
          <Loader2 className="w-8 h-8 text-primary-500 animate-spin" />
        </div>
      </div>
    )
  }

  const aiData = ticket.ai_classification
  const visionData = aiData?.resolution_check
  const visionRecord = visionData && typeof visionData === 'object' && !Array.isArray(visionData)
    ? visionData as Record<string, unknown>
    : null
  const visionResult = visionRecord ? {
    issue_resolved: booleanValue(visionRecord.issue_resolved),
    confidence: numberValue(visionRecord.confidence),
    explanation: stringValue(visionRecord.explanation),
    needs_review: booleanValue(visionRecord.needs_review),
  } : null
  const isOfficer   = user?.role === 'officer' || user?.role === 'admin'

  // Extract before photo for the location link.
  const beforePhoto = media.find((m) => m.media_type === 'before_photo')

  // ── RENDER ────────────────────────────────────────────────────────────────

  return (
    <div className="min-h-screen bg-gray-50">
      <Navbar />
      <div className="max-w-4xl mx-auto px-4 py-6 space-y-4">

        {/* Back link */}
        <Link
          to={isOfficer ? '/admin' : '/track'}
          className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700"
        >
          <ChevronLeft className="w-4 h-4" />
          Back
        </Link>

        {/* ── 1. Header ───────────────────────────────────────────────────── */}
        <div className="card">
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <span className="font-mono text-sm text-gray-400 flex items-center gap-1">
              <Hash className="w-3.5 h-3.5" />
              {ticket.ticket_number}
            </span>
            {ticket.priority && (
              <span className={priorityBadge(ticket.priority)}>{ticket.priority}</span>
            )}
            <span className={`text-xs font-medium px-2.5 py-1 rounded-full ${statusColor(ticket.status)}`}>
              {ticket.status}
            </span>
            {ticket.sla_breached && (
              <span className="inline-flex items-center gap-1 text-xs text-red-600 bg-red-50 border border-red-200 px-2 py-0.5 rounded-full">
                <AlertTriangle className="w-3 h-3" />
                SLA Breached
              </span>
            )}
          </div>

          <h1 className="text-xl font-bold text-gray-900 mb-1">{ticket.title}</h1>
          <p className="text-gray-600 text-sm mb-4 leading-relaxed">{ticket.description}</p>

          <div className="flex flex-wrap gap-4 text-xs text-gray-500">
            {ticket.category && (
              <span className="flex items-center gap-1">📂 {ticket.category}</span>
            )}
            {ticket.ward && (
              <span className="flex items-center gap-1">
                <MapPin className="w-3 h-3" /> {ticket.ward}
              </span>
            )}
            {ticket.department && (
              <span className="flex items-center gap-1">🏛 {ticket.department.name}</span>
            )}
            <span className="flex items-center gap-1">
              📅 {formatDate(ticket.created_at)}
            </span>
            {ticket.affected_citizens_count > 1 && (
              <span className="flex items-center gap-1">
                <Users className="w-3 h-3" />
                {ticket.affected_citizens_count} affected
              </span>
            )}
            {ticket.assigned_officer && (
              <span className="flex items-center gap-1">
                👮 Assigned to {ticket.assigned_officer.full_name}
              </span>
            )}
          </div>

          {ticket.address && (
            <p className="text-xs text-gray-400 mt-2 flex items-center gap-1">
              <MapPin className="w-3 h-3" /> {ticket.address}
            </p>
          )}
        </div>

        {/* ── 2. AI Classification Card ────────────────────────────────────── */}
        {isOfficer && (
          <AIClassificationCard
            ticketId={ticket.id}
            aiData={aiData ? {
              category: stringValue(aiData.category),
              department: stringValue(aiData.department),
              priority: stringValue(aiData.priority) ?? ticket.priority,
              urgency_score: numberValue(aiData.urgency_score) ?? ticket.urgency_score,
              reasoning: stringValue(aiData.reasoning) ?? ticket.ai_reasoning,
              sentiment: stringValue(aiData.sentiment) ?? ticket.ai_sentiment,
              affected_estimate: stringValue(aiData.affected_estimate),
              location_sensitive: booleanValue(aiData.location_sensitive),
              safety_risk: booleanValue(aiData.safety_risk),
            } : null}
            aiOverride={ticket.ai_override}
            onUpdated={refresh}
          />
        )}

        {/* ── 3. Duplicate Warning ─────────────────────────────────────────── */}
        {ticket.parent_ticket_id && (
          <DuplicateWarning
            parentId={ticket.parent_ticket_id}
            parentTicketNumber={ticket.parent_ticket_number || `#${ticket.parent_ticket_id}`}
            similarityScore={numberValue(aiData?.duplicate_score)}
            affectedCount={ticket.affected_citizens_count}
          />
        )}

        {/* ── 4. Evidence Photos ───────────────────────────────────────────── */}
        {media.length > 0 && (
          <div className="card">
            <h3 className="font-medium text-gray-800 mb-3 flex items-center gap-2">
              <Camera className="w-4 h-4" /> Evidence Photos
            </h3>
            <div className={`grid gap-3 ${media.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
              {media.map((m) => (
                <div key={m.id} className="relative rounded-xl overflow-hidden bg-gray-100">
                  <img
                    src={`/uploads/${m.file_path}`}
                    alt={m.media_type === 'before_photo' ? 'Before' : 'After'}
                    className="w-full object-cover max-h-52"
                  />
                  {/* Type badge */}
                  <div className="absolute top-2 left-2 bg-black/60 text-white text-xs px-2 py-0.5 rounded-full">
                    {m.media_type === 'before_photo' ? '📷 Before' : '✅ After'}
                  </div>
                  {/* Spoof flag */}
                  {m.gps_spoof_flagged && (
                    <div className="absolute top-2 right-2 bg-red-500 text-white text-xs px-2 py-0.5 rounded-full flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3" />
                      GPS Spoofed
                    </div>
                  )}
                  {/* GPS coordinates overlay */}
                  {m.capture_lat && (
                    <div className="absolute bottom-2 left-2 right-2 bg-black/60 text-white text-xs px-2 py-1 rounded-lg flex items-center gap-1">
                      <MapPin className="w-3 h-3 flex-shrink-0" />
                      {m.capture_lat.toFixed(5)}, {m.capture_lng?.toFixed(5)}
                      {m.gps_verified && (
                        <span className="ml-auto text-green-400">✓ GPS verified</span>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Map pin link when we have coordinates */}
            {(beforePhoto?.capture_lat || ticket.latitude) && (
              <a
                href={`https://www.openstreetmap.org/?mlat=${beforePhoto?.capture_lat || ticket.latitude}&mlon=${beforePhoto?.capture_lng || ticket.longitude}#map=17`}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 inline-flex items-center gap-1.5 text-xs text-blue-600 hover:underline"
              >
                <MapPin className="w-3.5 h-3.5" />
                View on Map
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        )}

        {/* ── 5. Resolution Verification Panel ─────────────────────────────── */}
        {(isOfficer || ticket.status === 'Resolved') && (
          <ResolutionVerificationPanel
            ticketId={ticket.id}
            ticketNumber={ticket.ticket_number}
            ticketStatus={ticket.status}
            ticketLat={ticket.latitude}
            ticketLng={ticket.longitude}
            resolutionNote={ticket.resolution_note}
            resolutionVerified={ticket.resolution_verified}
            citizenVerified={ticket.citizen_verified ?? undefined}
            aiVisionResult={visionResult}
            onUpdated={refresh}
          />
        )}

        {/* ── 6. Officer Action Panel — work log + status change ───────────── */}
        {isOfficer && (
          <OfficerActionPanel
            ticketId={ticket.id}
            currentStatus={ticket.status}
            onUpdated={refresh}
          />
        )}

        {/* ── 7. Audit Timeline ────────────────────────────────────────────── */}
        {ticket.events && ticket.events.length > 0 && (
          <div className="card">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-medium text-gray-800">Event Timeline</h3>
              {isOfficer && (
                <Link
                  to={`/officer/ticket/${ticket.id}/audit`}
                  className="text-xs text-primary-600 hover:underline flex items-center gap-1"
                >
                  Full Audit Chain →
                </Link>
              )}
            </div>
            <TicketTimeline events={ticket.events} showRaw={isOfficer} />
          </div>
        )}

      </div>
    </div>
  )
}
