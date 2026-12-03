/**
 * Public ticket tracking page — no login required.
 * Shows live status updates via WebSocket.
 */
import { useState, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { Search, CheckCircle2, AlertTriangle } from 'lucide-react'
import api, { getApiErrorMessage } from '@/services/api'
import { connectWebSocket } from '@/services/websocket'
import type { Ticket, TicketEvent } from '@/services/types'
import { statusColor, relativeTime } from '@/utils/format'
import Navbar from '@/components/common/Navbar'
import TicketTimeline from '@/components/citizen/TicketTimeline'

const STATUS_ORDER = [
  'Submitted', 'Triaged', 'Assigned', 'In Progress', 'Resolved', 'Verified', 'Closed',
]

export default function TrackTicketPage() {
  const { ticketNumber } = useParams<{ ticketNumber?: string }>()
  const navigate = useNavigate()
  const [input, setInput] = useState(ticketNumber || '')
  const [ticket, setTicket] = useState<Ticket & { events: TicketEvent[] } | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const fetchTicket = async (num: string) => {
    setLoading(true)
    setError(null)
    try {
      const { data } = await api.get(`/tickets/track/${num}`)
      setTicket(data)
    } catch (error: unknown) {
      setError(getApiErrorMessage(error, 'Ticket not found'))
    } finally {
      setLoading(false)
    }
  }

  // Auto-load if ticket number in URL
  useEffect(() => {
    if (ticketNumber) fetchTicket(ticketNumber)
  }, [ticketNumber])

  // WebSocket for live updates
  useEffect(() => {
    if (!ticket) return
    const ws = connectWebSocket(`/ws/ticket/${ticket.id}`, (msg) => {
      if (msg.type === 'status_changed' || msg.type === 'ticket_triaged') {
        fetchTicket(ticket.ticket_number)
      }
    })
    return () => ws.close()
  }, [ticket?.id])

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault()
    if (input.trim()) {
      navigate(`/track/${input.trim()}`)
      fetchTicket(input.trim())
    }
  }

  const currentStep = ticket ? STATUS_ORDER.indexOf(ticket.status) : -1

  return (
    <div className="min-h-screen bg-gray-50">
      <Navbar />
      <div className="max-w-2xl mx-auto px-4 py-8">
        <h1 className="text-2xl font-bold text-gray-900 mb-6">Track Your Complaint</h1>

        {/* Search */}
        <form onSubmit={handleSearch} className="flex gap-2 mb-6">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            className="input flex-1"
            placeholder="Enter ticket number e.g. GRV-20241215-AB1234"
          />
          <button type="submit" className="btn-primary flex items-center gap-2 px-5">
            <Search className="w-4 h-4" />
            Track
          </button>
        </form>

        {loading && (
          <div className="text-center py-12 text-gray-400">
            <div className="w-8 h-8 border-2 border-primary-500 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
            Fetching ticket…
          </div>
        )}

        {error && (
          <div className="card border-red-200 bg-red-50 text-red-700 flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 flex-shrink-0" />
            {error}
          </div>
        )}

        {ticket && (
          <div className="space-y-4">
            {/* Header */}
            <div className="card">
              <div className="flex items-start justify-between mb-2">
                <span className="text-sm font-mono text-gray-500">{ticket.ticket_number}</span>
                <span className={`text-xs font-medium px-2.5 py-1 rounded-full ${statusColor(ticket.status)}`}>
                  {ticket.status}
                </span>
              </div>
              <h2 className="text-lg font-semibold text-gray-900 mb-1">{ticket.title}</h2>
              {ticket.category && (
                <span className="text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded-full">
                  {ticket.category}
                </span>
              )}
              {ticket.ward && (
                <span className="text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded-full ml-1">
                  📍 {ticket.ward}
                </span>
              )}
            </div>

            {/* Progress stepper */}
            <div className="card">
              <h3 className="font-medium text-gray-700 mb-4">Progress</h3>
              <div className="flex items-center gap-1">
                {STATUS_ORDER.slice(0, 6).map((step, i) => (
                  <div key={step} className="flex items-center flex-1">
                    <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs flex-shrink-0 ${
                      i <= currentStep ? 'bg-primary-600 text-white' : 'bg-gray-200 text-gray-400'
                    }`}>
                      {i < currentStep ? <CheckCircle2 className="w-3.5 h-3.5" /> : i + 1}
                    </div>
                    {i < 5 && (
                      <div className={`flex-1 h-1 mx-0.5 ${i < currentStep ? 'bg-primary-600' : 'bg-gray-200'}`} />
                    )}
                  </div>
                ))}
              </div>
              <div className="flex justify-between mt-2">
                {STATUS_ORDER.slice(0, 6).map((step) => (
                  <span key={step} className="text-xs text-gray-500 text-center" style={{ width: '16%' }}>
                    {step.split(' ')[0]}
                  </span>
                ))}
              </div>
            </div>

            {/* Details */}
            <div className="card grid grid-cols-2 gap-3 text-sm">
              <div>
                <p className="text-gray-500 text-xs">Priority</p>
                <p className="font-medium">{ticket.priority || '—'}</p>
              </div>
              <div>
                <p className="text-gray-500 text-xs">Department</p>
                <p className="font-medium">{ticket.department?.name || '—'}</p>
              </div>
              <div>
                <p className="text-gray-500 text-xs">Submitted</p>
                <p className="font-medium">{relativeTime(ticket.created_at)}</p>
              </div>
              <div>
                <p className="text-gray-500 text-xs">SLA</p>
                <p className={`font-medium ${ticket.sla_breached ? 'text-red-600' : 'text-green-600'}`}>
                  {ticket.sla_breached ? '⚠ Breached' : '✓ On time'}
                </p>
              </div>
              {ticket.affected_citizens_count > 1 && (
                <div className="col-span-2">
                  <p className="text-xs text-orange-600 font-medium">
                    👥 {ticket.affected_citizens_count} citizens reported this issue
                  </p>
                </div>
              )}
            </div>

            {/* Timeline */}
            {ticket.events && ticket.events.length > 0 && (
              <TicketTimeline events={ticket.events} />
            )}

            {/* Citizen verification prompt — shown when resolved but not yet verified by citizen */}
            {ticket.status === 'Resolved' && ticket.citizen_verified == null && (
              <div className="card border-green-200 bg-green-50">
                <h3 className="font-medium text-green-800 mb-2">🔧 Issue Resolved</h3>
                <p className="text-sm text-green-700 mb-3">
                  {ticket.resolution_note || 'The department has marked this issue as resolved.'}
                </p>
                <div className="flex gap-2">
                  <button
                    onClick={async () => {
                      await api.post(`/tickets/${ticket.id}/citizen-verify`, { accepted: true })
                      fetchTicket(ticket.ticket_number)
                    }}
                    className="btn-primary flex-1 text-sm py-2">
                    ✓ Confirm Resolved
                  </button>
                  <button
                    onClick={async () => {
                      await api.post(`/tickets/${ticket.id}/citizen-verify`, {
                        accepted: false,
                        reason: 'Issue not resolved'
                      })
                      fetchTicket(ticket.ticket_number)
                    }}
                    className="btn-danger flex-1 text-sm py-2">
                    ✗ Not Resolved
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
