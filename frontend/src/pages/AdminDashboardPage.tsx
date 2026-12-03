/**
 * Admin Dashboard — KPIs, map, charts, ticket table, hotspots.
 *
 * Live WebSocket connection: when a ticket is triaged or status changes,
 * the KPI strip auto-refreshes.
 */
import { useState, useEffect, useCallback } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'react-hot-toast'
import {
  AlertTriangle, TrendingUp, CheckCircle2, Clock,
  Users, Zap, RefreshCw, Wifi, WifiOff,
} from 'lucide-react'
import api from '@/services/api'
import type { DashboardKPI, CategoryStat, DepartmentPerf, ResolutionTrendPoint } from '@/services/types'
import Navbar from '@/components/common/Navbar'
import TicketTable from '@/components/admin/TicketTable'
import AdminMap from '@/components/map/AdminMap'
import CategoryPieChart from '@/components/charts/CategoryPieChart'
import ResolutionTrendChart from '@/components/charts/ResolutionTrendChart'
import DepartmentPerfChart from '@/components/charts/DepartmentPerfChart'
import HotspotPanel from '@/components/admin/HotspotPanel'
import OfficerManagementPanel from '@/components/admin/OfficerManagementPanel'
import { wsClient } from '@/services/websocket'
import { useAuthStore } from '@/store/authStore'

type Tab = 'overview' | 'tickets' | 'map' | 'hotspots' | 'officers'

export default function AdminDashboardPage() {
  const user = useAuthStore((s) => s.user)
  const qc   = useQueryClient()
  const [activeTab, setActiveTab] = useState<Tab>('overview')
  const [wsConnected, setWsConnected] = useState(false)
  const [slaRunning, setSlaRunning] = useState(false)
  // Track newly-arriving ticket IDs for a brief highlight
  const [newTicketIds, setNewTicketIds] = useState<number[]>([])

  // ── Data queries ────────────────────────────────────────────────────────────

  const { data: kpi, refetch: refetchKpi } = useQuery<DashboardKPI>({
    queryKey: ['kpi'],
    queryFn: () => api.get('/dashboard/kpi').then((r) => r.data),
    refetchInterval: 60_000,
  })

  const { data: catStats } = useQuery<CategoryStat[]>({
    queryKey: ['catStats'],
    queryFn: () => api.get('/dashboard/category-stats').then((r) => r.data),
  })

  const { data: trend } = useQuery<ResolutionTrendPoint[]>({
    queryKey: ['trend'],
    queryFn: () => api.get('/dashboard/resolution-trend').then((r) => r.data),
  })

  const { data: deptPerf } = useQuery<DepartmentPerf[]>({
    queryKey: ['deptPerf'],
    queryFn: () => api.get('/dashboard/department-performance').then((r) => r.data),
  })

  // ── WebSocket ───────────────────────────────────────────────────────────────

  useEffect(() => {
    if (!user) return
    wsClient.connect(user.user_id, user.role)
    setWsConnected(true)

    const handleMsg = (msg: Record<string, unknown>) => {
      const type = msg.type as string

      if (type === 'ticket_triaged' || type === 'status_changed') {
        // Invalidate KPI and ticket table
        qc.invalidateQueries({ queryKey: ['kpi'] })
        qc.invalidateQueries({ queryKey: ['admin-tickets'] })
        qc.invalidateQueries({ queryKey: ['mapData'] })

        // Flash the new ticket
        if (type === 'ticket_triaged' && msg.ticket_id) {
          const id = msg.ticket_id as number
          setNewTicketIds((prev) => [...prev, id])
          setTimeout(() => setNewTicketIds((prev) => prev.filter((i) => i !== id)), 5_000)
        }
      }
    }

    wsClient.on('ticket_triaged', handleMsg)
    wsClient.on('status_changed', handleMsg)

    return () => {
      wsClient.off('ticket_triaged', handleMsg)
      wsClient.off('status_changed', handleMsg)
    }
  }, [user?.user_id])

  // ── SLA check ───────────────────────────────────────────────────────────────

  const runSlaCheck = useCallback(async () => {
    setSlaRunning(true)
    try {
      const { data } = await api.post('/tickets/admin/check-sla')
      toast.success(`SLA check done — ${data.breached_count} new breaches flagged`)
      qc.invalidateQueries({ queryKey: ['kpi'] })
      qc.invalidateQueries({ queryKey: ['admin-tickets'] })
    } catch {
      toast.error('SLA check failed')
    } finally {
      setSlaRunning(false)
    }
  }, [qc])

  // ── KPI card config ─────────────────────────────────────────────────────────

  const kpiCards = kpi ? [
    {
      label: 'Open Tickets',
      value: kpi.total_open,
      icon: <Clock className="w-5 h-5" />,
      color: 'text-blue-600 bg-blue-50 border-blue-100',
    },
    {
      label: 'Resolved',
      value: kpi.total_resolved,
      icon: <CheckCircle2 className="w-5 h-5" />,
      color: 'text-green-600 bg-green-50 border-green-100',
    },
    {
      label: 'SLA Breached',
      value: kpi.total_sla_breached,
      icon: <AlertTriangle className="w-5 h-5" />,
      color: 'text-red-600 bg-red-50 border-red-100',
    },
    {
      label: 'Critical Open',
      value: kpi.critical_open,
      icon: <Zap className="w-5 h-5" />,
      color: 'text-orange-600 bg-orange-50 border-orange-100',
    },
    {
      label: "Today's",
      value: kpi.todays_submissions,
      icon: <TrendingUp className="w-5 h-5" />,
      color: 'text-purple-600 bg-purple-50 border-purple-100',
    },
    {
      label: 'Avg Resolution',
      value: kpi.avg_resolution_hours != null ? `${kpi.avg_resolution_hours}h` : '—',
      icon: <Users className="w-5 h-5" />,
      color: 'text-teal-600 bg-teal-50 border-teal-100',
    },
  ] : []

  const tabs: { id: Tab; label: string }[] = [
    { id: 'overview', label: '📊 Overview' },
    { id: 'tickets', label: '🎫 Tickets' },
    { id: 'map', label: '🗺 Map' },
    { id: 'hotspots', label: '🔥 Hotspots' },
    { id: 'officers', label: '👮 Officers' },
  ]

  return (
    <div className="min-h-screen bg-gray-50">
      <Navbar />
      <div className="max-w-7xl mx-auto px-4 py-6">

        {/* Header row */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Admin Dashboard</h1>
            <div className="flex items-center gap-2 mt-0.5">
              {wsConnected ? (
                <span className="flex items-center gap-1 text-xs text-green-600">
                  <Wifi className="w-3 h-3" /> Live
                </span>
              ) : (
                <span className="flex items-center gap-1 text-xs text-gray-400">
                  <WifiOff className="w-3 h-3" /> Offline
                </span>
              )}
              <span className="text-xs text-gray-400">• auto-refresh 60s</span>
            </div>
          </div>

          <div className="flex gap-2">
            <button
              onClick={() => {
                refetchKpi()
                qc.invalidateQueries({ queryKey: ['admin-tickets'] })
              }}
              className="btn-secondary text-sm flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
            <button
              onClick={runSlaCheck}
              disabled={slaRunning}
              className="btn-secondary text-sm flex items-center gap-1.5"
            >
              {slaRunning ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5" />
              )}
              Check SLAs
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 bg-gray-200 p-1 rounded-xl mb-6 w-fit overflow-x-auto">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id)}
              className={`px-4 py-1.5 rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${
                activeTab === t.id
                  ? 'bg-white text-gray-900 shadow-sm'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* ── Overview tab ────────────────────────────────────────────────── */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            {/* KPI cards */}
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
              {kpiCards.map((k) => (
                <div key={k.label} className={`card border ${k.color.split(' ')[2]}`}>
                  <div className={`inline-flex p-2 rounded-lg ${k.color.split(' ').slice(0, 2).join(' ')} mb-2`}>
                    {k.icon}
                  </div>
                  <p className="text-2xl font-bold text-gray-900">{k.value}</p>
                  <p className="text-xs text-gray-500 mt-0.5">{k.label}</p>
                </div>
              ))}
            </div>

            {/* Charts */}
            <div className="grid md:grid-cols-2 gap-6">
              {catStats && catStats.length > 0 && <CategoryPieChart data={catStats} />}
              {trend && trend.length > 0 && <ResolutionTrendChart data={trend} />}
            </div>

            {/* Department performance */}
            {deptPerf && deptPerf.length > 0 && (
              <DepartmentPerfChart data={deptPerf} />
            )}
          </div>
        )}

        {/* ── Tickets tab ─────────────────────────────────────────────────── */}
        {activeTab === 'tickets' && (
          <TicketTable highlightIds={newTicketIds} />
        )}

        {/* ── Map tab ─────────────────────────────────────────────────────── */}
        {activeTab === 'map' && (
          <div style={{ height: '75vh' }}>
            <AdminMap />
          </div>
        )}

        {/* ── Hotspots tab ────────────────────────────────────────────────── */}
        {activeTab === 'hotspots' && <HotspotPanel />}

        {/* ── Officers tab ───────────────────────────────────────────────── */}
        {activeTab === 'officers' && <OfficerManagementPanel />}

      </div>
    </div>
  )
}
