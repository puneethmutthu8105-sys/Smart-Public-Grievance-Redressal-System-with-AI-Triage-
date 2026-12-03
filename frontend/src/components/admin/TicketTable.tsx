/**
 * TicketTable
 * Filterable, sortable ticket table for admin.
 * Supports:
 *   - Text search, status/priority/category/ward filters
 *   - Row-level checkbox multi-select
 *   - Bulk assign officer (via BulkAssignModal)
 *   - Live highlight for newly arrived tickets (via highlightIds prop)
 */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Search, UserPlus, X, ChevronDown, ChevronUp } from 'lucide-react'
import api from '@/services/api'
import type { Ticket } from '@/services/types'
import { priorityBadge, statusColor, relativeTime } from '@/utils/format'
import BulkAssignModal from './BulkAssignModal'

const CATEGORIES = [
  'Pothole', 'Street Light', 'Drainage', 'Garbage', 'Water Supply',
  'Encroachment', 'Noise', 'Air Quality', 'Stray Animals',
  'Road Damage', 'Sewage', 'Tree Hazard', 'Traffic', 'Other',
]
const STATUSES   = ['Submitted', 'Triaged', 'Assigned', 'In Progress', 'Resolved', 'Verified', 'Closed', 'Reopened']
const PRIORITIES = ['Critical', 'High', 'Medium', 'Low']

type SortField = 'created_at' | 'urgency_score' | 'priority'
type SortDir   = 'asc' | 'desc'

interface Props {
  highlightIds?: number[]  // IDs to briefly flash green (from live WS events)
}

export default function TicketTable({ highlightIds = [] }: Props) {
  const qc = useQueryClient()

  // ── Filter state ───────────────────────────────────────────────────────────
  const [search,   setSearch]   = useState('')
  const [status,   setStatus]   = useState('')
  const [priority, setPriority] = useState('')
  const [category, setCategory] = useState('')
  const [ward,     setWard]     = useState('')

  // ── Sort state ────────────────────────────────────────────────────────────
  const [sortField, setSortField] = useState<SortField>('urgency_score')
  const [sortDir,   setSortDir]   = useState<SortDir>('desc')

  // ── Selection state ────────────────────────────────────────────────────────
  const [selected,     setSelected]     = useState<number[]>([])
  const [showAssign,   setShowAssign]   = useState(false)
  const [showFilters,  setShowFilters]  = useState(false)

  // ── Data ───────────────────────────────────────────────────────────────────
  const { data: tickets = [] } = useQuery<Ticket[]>({
    queryKey: ['admin-tickets', search, status, priority, category, ward],
    queryFn: () => api.get('/tickets', {
      params: {
        search:   search   || undefined,
        status:   status   || undefined,
        priority: priority || undefined,
        category: category || undefined,
        ward:     ward     || undefined,
        limit: 200,
      },
    }).then((r) => r.data),
  })

  // ── Client-side sort ───────────────────────────────────────────────────────
  const sorted = [...tickets].sort((a, b) => {
    let av: number | string = 0
    let bv: number | string = 0
    if (sortField === 'urgency_score') {
      av = a.urgency_score ?? 0; bv = b.urgency_score ?? 0
    } else if (sortField === 'created_at') {
      av = a.created_at; bv = b.created_at
    } else if (sortField === 'priority') {
      const order = { Critical: 0, High: 1, Medium: 2, Low: 3 }
      av = order[(a.priority as keyof typeof order) ?? 'Low'] ?? 4
      bv = order[(b.priority as keyof typeof order) ?? 'Low'] ?? 4
    }
    if (av < bv) return sortDir === 'asc' ? -1 : 1
    if (av > bv) return sortDir === 'asc' ? 1 : -1
    return 0
  })

  // ── Helpers ────────────────────────────────────────────────────────────────
  const toggleSelect = (id: number) => {
    setSelected((prev) => prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id])
  }

  const selectAll = () => {
    setSelected(selected.length === sorted.length ? [] : sorted.map((t) => t.id))
  }

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => d === 'asc' ? 'desc' : 'asc')
    } else {
      setSortField(field)
      setSortDir('desc')
    }
  }

  const SortIcon = ({ field }: { field: SortField }) => {
    if (sortField !== field) return <ChevronDown className="w-3 h-3 text-gray-300 inline" />
    return sortDir === 'asc'
      ? <ChevronUp className="w-3 h-3 text-primary-600 inline" />
      : <ChevronDown className="w-3 h-3 text-primary-600 inline" />
  }

  const clearFilters = () => {
    setSearch(''); setStatus(''); setPriority(''); setCategory(''); setWard('')
  }
  const hasFilters = !!(search || status || priority || category || ward)

  return (
    <div>
      {/* Filter bar */}
      <div className="card mb-3">
        <div className="flex flex-wrap gap-2 items-center">
          {/* Search */}
          <div className="flex items-center gap-2 flex-1 min-w-48">
            <Search className="w-4 h-4 text-gray-400 flex-shrink-0" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="input py-1.5 text-sm flex-1"
              placeholder="Search tickets…"
            />
          </div>

          {/* Toggleable advanced filters */}
          <button
            onClick={() => setShowFilters((v) => !v)}
            className={`btn-secondary text-sm py-1.5 ${showFilters ? 'bg-primary-50 border-primary-300' : ''}`}
          >
            Filters {showFilters ? '▲' : '▼'}
          </button>

          {hasFilters && (
            <button onClick={clearFilters} className="text-xs text-gray-500 hover:text-red-500 flex items-center gap-0.5">
              <X className="w-3.5 h-3.5" /> Clear
            </button>
          )}

          <span className="text-sm text-gray-500 ml-auto">{sorted.length} tickets</span>
        </div>

        {showFilters && (
          <div className="flex flex-wrap gap-2 mt-3 pt-3 border-t border-gray-100">
            <select value={status} onChange={(e) => setStatus(e.target.value)} className="input py-1.5 text-sm w-auto">
              <option value="">All Status</option>
              {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <select value={priority} onChange={(e) => setPriority(e.target.value)} className="input py-1.5 text-sm w-auto">
              <option value="">All Priority</option>
              {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <select value={category} onChange={(e) => setCategory(e.target.value)} className="input py-1.5 text-sm w-auto">
              <option value="">All Categories</option>
              {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <input
              value={ward}
              onChange={(e) => setWard(e.target.value)}
              className="input py-1.5 text-sm w-32"
              placeholder="Ward…"
            />
          </div>
        )}
      </div>

      {/* Bulk action bar */}
      {selected.length > 0 && (
        <div className="bg-primary-50 border border-primary-200 rounded-xl px-4 py-2.5 mb-3 flex items-center gap-3 flex-wrap">
          <span className="text-sm text-primary-700 font-medium">{selected.length} selected</span>
          <button
            onClick={() => setShowAssign(true)}
            className="btn-primary text-sm py-1.5 flex items-center gap-1.5"
          >
            <UserPlus className="w-3.5 h-3.5" />
            Assign Officer
          </button>
          <button
            onClick={() => setSelected([])}
            className="btn-secondary text-sm py-1.5"
          >
            Clear
          </button>
        </div>
      )}

      {/* Table */}
      <div className="card overflow-x-auto p-0">
        <table className="min-w-full text-sm">
          <thead className="bg-gray-50 border-b border-gray-200">
            <tr>
              <th className="px-3 py-3 text-left w-8">
                <input
                  type="checkbox"
                  onChange={selectAll}
                  checked={selected.length === sorted.length && sorted.length > 0}
                  className="rounded"
                />
              </th>
              <th className="px-3 py-3 text-left font-medium text-gray-500 whitespace-nowrap">Ticket</th>
              <th className="px-3 py-3 text-left font-medium text-gray-500">Title</th>
              <th className="px-3 py-3 text-left font-medium text-gray-500">Category</th>
              <th
                className="px-3 py-3 text-left font-medium text-gray-500 whitespace-nowrap cursor-pointer select-none"
                onClick={() => handleSort('priority')}
              >
                Priority <SortIcon field="priority" />
              </th>
              <th className="px-3 py-3 text-left font-medium text-gray-500">Status</th>
              <th className="px-3 py-3 text-left font-medium text-gray-500">Ward</th>
              <th
                className="px-3 py-3 text-left font-medium text-gray-500 whitespace-nowrap cursor-pointer select-none"
                onClick={() => handleSort('created_at')}
              >
                Age <SortIcon field="created_at" />
              </th>
              <th
                className="px-3 py-3 text-left font-medium text-gray-500 whitespace-nowrap cursor-pointer select-none"
                onClick={() => handleSort('urgency_score')}
              >
                Score <SortIcon field="urgency_score" />
              </th>
              <th className="px-3 py-3 text-left font-medium text-gray-500">SLA</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {sorted.map((t) => {
              const isNew = highlightIds.includes(t.id)
              return (
                <tr
                  key={t.id}
                  className={`hover:bg-gray-50 transition-colors ${isNew ? 'bg-green-50 animate-pulse' : ''}`}
                >
                  <td className="px-3 py-2.5">
                    <input
                      type="checkbox"
                      checked={selected.includes(t.id)}
                      onChange={() => toggleSelect(t.id)}
                      className="rounded"
                    />
                  </td>
                  <td className="px-3 py-2.5">
                    <Link
                      to={`/officer/ticket/${t.id}`}
                      className="font-mono text-xs text-primary-600 hover:underline whitespace-nowrap"
                    >
                      {t.ticket_number}
                    </Link>
                  </td>
                  <td className="px-3 py-2.5 max-w-xs truncate font-medium text-gray-800">
                    {t.title}
                  </td>
                  <td className="px-3 py-2.5 text-gray-500 text-xs">{t.category || '—'}</td>
                  <td className="px-3 py-2.5">
                    {t.priority && (
                      <span className={priorityBadge(t.priority)}>{t.priority}</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${statusColor(t.status)}`}>
                      {t.status}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-gray-500 text-xs">{t.ward || '—'}</td>
                  <td className="px-3 py-2.5 text-gray-400 text-xs whitespace-nowrap">
                    {relativeTime(t.created_at)}
                  </td>
                  <td className="px-3 py-2.5 text-center">
                    <span className="text-sm font-bold text-gray-700">
                      {t.urgency_score ?? '—'}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    {t.sla_breached && (
                      <span className="text-xs text-red-600 font-medium whitespace-nowrap">⚠ Breached</span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {sorted.length === 0 && (
          <div className="text-center py-12 text-gray-400 text-sm">
            No tickets match the current filters
          </div>
        )}
      </div>

      {/* Bulk assign modal */}
      {showAssign && (
        <BulkAssignModal
          ticketIds={selected}
          onClose={() => setShowAssign(false)}
          onDone={() => {
            setShowAssign(false)
            setSelected([])
            qc.invalidateQueries({ queryKey: ['admin-tickets'] })
          }}
        />
      )}
    </div>
  )
}
