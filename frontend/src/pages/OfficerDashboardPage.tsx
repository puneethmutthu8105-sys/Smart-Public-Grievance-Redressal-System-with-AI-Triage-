/**
 * Officer Dashboard — assigned ticket queue with live WebSocket updates.
 *
 * Shows tickets assigned to this officer (or all tickets for admin).
 * Live push: new_assignment toasts and auto-refetch.
 */
import { useState, useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Clock, AlertCircle, CheckCircle2, RefreshCw, Wifi, WifiOff } from 'lucide-react'
import api from '@/services/api'
import type { Ticket } from '@/services/types'
import { priorityBadge, statusColor, relativeTime } from '@/utils/format'
import Navbar from '@/components/common/Navbar'
import { useAuthStore } from '@/store/authStore'
import { wsClient } from '@/services/websocket'
import { toast } from 'react-hot-toast'

export default function OfficerDashboardPage() {
  const user = useAuthStore((s) => s.user)
  const qc   = useQueryClient()
  const [filter,      setFilter]      = useState<string>('open')
  const [wsConnected, setWsConnected] = useState(false)

  const { data: tickets = [], isError, isFetching, refetch } = useQuery<Ticket[]>({
    queryKey: ['officer-tickets', user?.user_id],
    queryFn: () => api.get('/tickets', { params: { limit: 200 } }).then((r) => r.data),
    refetchInterval: 30_000,
  })

  const visibleTickets = tickets.filter((ticket) => {
    if (filter === 'open') return ticket.status === 'Assigned'
    if (filter === 'progress') return ticket.status === 'In Progress'
    return true
  })

  // ── WebSocket ─────────────────────────────────────────────────────────────

  useEffect(() => {
    if (!user) return
    wsClient.connect(user.user_id, user.role)
    setWsConnected(true)

    const handleAssignment = (msg: Record<string, unknown>) => {
      if (msg.type === 'new_assignment') {
        toast.success(`New ticket assigned: ${msg.ticket_number}`)
        qc.invalidateQueries({ queryKey: ['officer-tickets'] })
      }
      if (msg.type === 'status_changed') {
        qc.invalidateQueries({ queryKey: ['officer-tickets'] })
      }
    }

    wsClient.on('new_assignment', handleAssignment)
    wsClient.on('status_changed', handleAssignment)

    return () => {
      wsClient.off('new_assignment', handleAssignment)
      wsClient.off('status_changed', handleAssignment)
    }
  }, [user?.user_id])

  // ── Summary counts ────────────────────────────────────────────────────────

  const counts = {
    assigned:   tickets.filter((t) => t.status === 'Assigned').length,
    inProgress: tickets.filter((t) => t.status === 'In Progress').length,
    slaBreached: tickets.filter((t) => t.sla_breached).length,
    critical:   tickets.filter((t) => t.priority === 'Critical').length,
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <Navbar />
      <div className="max-w-5xl mx-auto px-4 py-6">

        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">My Tickets</h1>
            <div className="flex items-center gap-2 mt-0.5">
              <span className="text-sm text-gray-500">Hello, {user?.full_name}</span>
              {wsConnected ? (
                <span className="flex items-center gap-1 text-xs text-green-600">
                  <Wifi className="w-3 h-3" /> Live
                </span>
              ) : (
                <span className="flex items-center gap-1 text-xs text-gray-400">
                  <WifiOff className="w-3 h-3" /> Offline
                </span>
              )}
            </div>
          </div>

          {/* Filter tabs */}
          <div className="flex gap-2">
            {(['open', 'progress', 'all'] as const).map((f) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                  filter === f
                    ? 'bg-primary-600 text-white'
                    : 'bg-white text-gray-700 border border-gray-200 hover:border-gray-300'
                }`}
              >
                {f === 'open' ? 'Assigned' : f === 'progress' ? 'In Progress' : 'All'}
              </button>
            ))}
          </div>
        </div>

        {/* Summary row */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
          {[
            { label: 'Assigned',    count: counts.assigned,    color: 'text-blue-600 bg-blue-50' },
            { label: 'In Progress', count: counts.inProgress,  color: 'text-yellow-600 bg-yellow-50' },
            { label: 'SLA Breached',count: counts.slaBreached, color: 'text-red-600 bg-red-50' },
            { label: 'Critical',    count: counts.critical,    color: 'text-orange-600 bg-orange-50' },
          ].map((s) => (
            <div key={s.label} className="card text-center">
              <p className={`text-3xl font-bold ${s.color.split(' ')[0]}`}>{s.count}</p>
              <p className="text-xs text-gray-500 mt-0.5">{s.label}</p>
            </div>
          ))}
        </div>

        {/* Ticket list */}
        <div className="space-y-3">
          {isError && (
            <div className="card text-center py-8">
              <p className="text-sm text-red-600">Could not load your tickets.</p>
              <button onClick={() => refetch()} className="btn-secondary mt-3 inline-flex items-center gap-2">
                <RefreshCw className="w-4 h-4" /> Try again
              </button>
            </div>
          )}

          {!isError && isFetching && tickets.length === 0 && (
            <div className="card text-center text-gray-500 py-12">Loading your tickets…</div>
          )}

          {!isError && !isFetching && visibleTickets.length === 0 && (
            <div className="card text-center text-gray-400 py-12">
              <CheckCircle2 className="w-10 h-10 mx-auto mb-2 text-gray-200" />
              <p>No tickets in this view</p>
            </div>
          )}

          {visibleTickets.map((ticket) => (
            <Link
              key={ticket.id}
              to={`/officer/ticket/${ticket.id}`}
              className="card hover:shadow-md transition-shadow block"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  {/* Badges row */}
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    <span className="font-mono text-xs text-gray-400">{ticket.ticket_number}</span>
                    {ticket.priority && (
                      <span className={priorityBadge(ticket.priority)}>{ticket.priority}</span>
                    )}
                    <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${statusColor(ticket.status)}`}>
                      {ticket.status}
                    </span>
                    {ticket.sla_breached && (
                      <span className="flex items-center gap-0.5 text-xs text-red-600 font-medium">
                        <AlertCircle className="w-3 h-3" /> SLA
                      </span>
                    )}
                    {ticket.affected_citizens_count > 1 && (
                      <span className="text-xs text-orange-600">
                        👥 {ticket.affected_citizens_count}
                      </span>
                    )}
                  </div>

                  {/* Title */}
                  <h3 className="font-medium text-gray-900 truncate">{ticket.title}</h3>

                  {/* Meta */}
                  <p className="text-xs text-gray-500 mt-0.5 flex items-center gap-1 flex-wrap">
                    {ticket.category && <span>{ticket.category}</span>}
                    {ticket.ward && <><span>·</span><span>📍 {ticket.ward}</span></>}
                    <span>·</span>
                    <span className="flex items-center gap-0.5">
                      <Clock className="w-3 h-3" />
                      {relativeTime(ticket.created_at)}
                    </span>
                  </p>
                </div>

                {/* Urgency score */}
                <div className="text-right flex-shrink-0">
                  <p className={`text-2xl font-bold ${
                    (ticket.urgency_score ?? 0) >= 80
                      ? 'text-red-600'
                      : (ticket.urgency_score ?? 0) >= 60
                      ? 'text-orange-500'
                      : 'text-gray-600'
                  }`}>
                    {ticket.urgency_score ?? '—'}
                  </p>
                  <p className="text-xs text-gray-400">urgency</p>
                </div>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </div>
  )
}
