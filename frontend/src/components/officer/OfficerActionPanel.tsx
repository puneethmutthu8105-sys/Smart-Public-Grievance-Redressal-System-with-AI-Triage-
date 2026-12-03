/**
 * OfficerActionPanel
 * Replaces the basic "Update Status" card on TicketDetailPage.
 *
 * Two tabs:
 *   1. Work Log  — officer posts timestamped solving-step notes
 *                  (does NOT change ticket status; purely a progress trail)
 *   2. Status    — officer changes the ticket status with an optional note
 *
 * Work log entries appear immediately in the Event Timeline below via
 * React Query cache invalidation + WebSocket push.
 */
import { useState } from 'react'
import { ClipboardList, RefreshCw, CheckCircle2, Loader2 } from 'lucide-react'
import { toast } from 'react-hot-toast'
import api, { getApiErrorMessage } from '@/services/api'

// ── Preset solving steps ──────────────────────────────────────────────────────

const STEP_PRESETS = [
  { label: 'Team Dispatched',       icon: '🚗', hint: 'Field team sent to location' },
  { label: 'Site Inspection Done',  icon: '🔍', hint: 'Inspection complete, issue confirmed' },
  { label: 'Material Ordered',      icon: '📦', hint: 'Required materials/equipment ordered' },
  { label: 'Work In Progress',      icon: '🔧', hint: 'Repair/fixing actively under way' },
  { label: 'Partially Resolved',    icon: '⚠️',  hint: 'Partial fix applied, follow-up needed' },
  { label: 'Contractor Engaged',    icon: '👷', hint: 'External contractor assigned' },
  { label: 'Waiting for Materials', icon: '⏳', hint: 'Blocked — awaiting parts/material' },
  { label: 'Escalated to Senior',   icon: '📢', hint: 'Escalated to senior officer/department' },
  { label: 'Work Complete',         icon: '✅', hint: 'Work done, verification pending' },
  { label: 'Custom…',              icon: '✏️',  hint: 'Type your own step' },
]

const STATUSES = [
  { value: 'Triaged',     label: 'Triaged',      desc: 'AI has classified; ready for assignment' },
  { value: 'Assigned',    label: 'Assigned',      desc: 'Officer has been assigned' },
  { value: 'In Progress', label: 'In Progress',   desc: 'Work is actively under way' },
  { value: 'Resolved',    label: 'Resolved',      desc: 'Issue fixed; pending citizen verification' },
  { value: 'Closed',      label: 'Closed',        desc: 'Fully closed' },
  { value: 'Reopened',    label: 'Reopened',       desc: 'Citizen rejected; reopen for rework' },
]

interface Props {
  ticketId: number
  currentStatus: string
  onUpdated: () => void
}

export default function OfficerActionPanel({ ticketId, currentStatus, onUpdated }: Props) {
  const [tab, setTab] = useState<'log' | 'status'>('log')

  // ── Work-log state ──────────────────────────────────────────────────────────
  const [selectedPreset, setSelectedPreset] = useState('')
  const [customStep,     setCustomStep]     = useState('')
  const [logNote,        setLogNote]        = useState('')
  const [completion,     setCompletion]     = useState<number | ''>('')
  const [submittingLog,  setSubmittingLog]  = useState(false)

  // ── Status-change state ─────────────────────────────────────────────────────
  const [newStatus,     setNewStatus]     = useState('')
  const [statusNote,    setStatusNote]    = useState('')
  const [updatingStatus,setUpdatingStatus]= useState(false)

  // ── Work log submit ─────────────────────────────────────────────────────────

  const submitWorkLog = async () => {
    const step = selectedPreset === 'Custom…' ? customStep.trim() : selectedPreset
    if (!step) {
      toast.error('Please choose or type a step label')
      return
    }
    if (!logNote.trim()) {
      toast.error('Please add a note describing what was done')
      return
    }

    setSubmittingLog(true)
    try {
      await api.post(`/tickets/${ticketId}/work-log`, {
        step,
        note: logNote.trim(),
        completion_pct: completion !== '' ? Number(completion) : undefined,
      })
      toast.success(`Step logged: "${step}"`)
      setSelectedPreset('')
      setCustomStep('')
      setLogNote('')
      setCompletion('')
      onUpdated()
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Could not save work log'))
    } finally {
      setSubmittingLog(false)
    }
  }

  // ── Status update ───────────────────────────────────────────────────────────

  const submitStatus = async () => {
    if (!newStatus) {
      toast.error('Please select a new status')
      return
    }
    setUpdatingStatus(true)
    try {
      await api.patch(`/tickets/${ticketId}/status`, {
        status: newStatus,
        note: statusNote.trim() || undefined,
      })
      toast.success(`Status → ${newStatus}`)
      setNewStatus('')
      setStatusNote('')
      onUpdated()
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Status update failed'))
    } finally {
      setUpdatingStatus(false)
    }
  }

  // ── Render ──────────────────────────────────────────────────────────────────

  const isCustom = selectedPreset === 'Custom…'

  return (
    <div className="card border-blue-200 overflow-hidden p-0">
      {/* Tab bar */}
      <div className="flex border-b border-blue-100">
        <button
          onClick={() => setTab('log')}
          className={`flex-1 flex items-center justify-center gap-2 py-3 text-sm font-medium transition-colors ${
            tab === 'log'
              ? 'bg-blue-50 text-blue-700 border-b-2 border-blue-500'
              : 'text-gray-500 hover:text-gray-700 hover:bg-gray-50'
          }`}
        >
          <ClipboardList className="w-4 h-4" />
          Add Solving Step
        </button>
        <button
          onClick={() => setTab('status')}
          className={`flex-1 flex items-center justify-center gap-2 py-3 text-sm font-medium transition-colors ${
            tab === 'status'
              ? 'bg-blue-50 text-blue-700 border-b-2 border-blue-500'
              : 'text-gray-500 hover:text-gray-700 hover:bg-gray-50'
          }`}
        >
          <RefreshCw className="w-4 h-4" />
          Change Status
        </button>
      </div>

      {/* ── Work Log Tab ─────────────────────────────────────────────────── */}
      {tab === 'log' && (
        <div className="p-4 space-y-4">
          <p className="text-xs text-gray-500">
            Log each solving step you take. These appear in the citizen-visible timeline
            and are permanently recorded in the audit chain.
          </p>

          {/* Step preset grid */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Step
            </label>
            <div className="grid grid-cols-2 gap-2">
              {STEP_PRESETS.map((p) => (
                <button
                  key={p.label}
                  onClick={() => setSelectedPreset(p.label)}
                  className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-sm transition-all text-left ${
                    selectedPreset === p.label
                      ? 'border-blue-400 bg-blue-50 text-blue-800 font-medium'
                      : 'border-gray-200 text-gray-700 hover:border-gray-300 hover:bg-gray-50'
                  }`}
                >
                  <span className="text-base flex-shrink-0">{p.icon}</span>
                  <span className="leading-tight">{p.label}</span>
                </button>
              ))}
            </div>

            {/* Hint text for selected preset */}
            {selectedPreset && selectedPreset !== 'Custom…' && (
              <p className="text-xs text-gray-400 mt-1.5 ml-1">
                {STEP_PRESETS.find((p) => p.label === selectedPreset)?.hint}
              </p>
            )}
          </div>

          {/* Custom step input */}
          {isCustom && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">
                Custom Step Label
              </label>
              <input
                value={customStep}
                onChange={(e) => setCustomStep(e.target.value)}
                maxLength={80}
                className="input"
                placeholder="e.g. Utility board contacted…"
                autoFocus
              />
            </div>
          )}

          {/* Note textarea */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">
              Progress Note <span className="text-red-500">*</span>
            </label>
            <textarea
              value={logNote}
              onChange={(e) => setLogNote(e.target.value)}
              rows={3}
              maxLength={1000}
              className="input resize-none"
              placeholder="Describe what was done, materials used, issues encountered…"
            />
            <p className="text-xs text-gray-400 text-right mt-0.5">{logNote.length}/1000</p>
          </div>

          {/* Completion % (optional) */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">
              Completion <span className="text-gray-400 font-normal">(optional)</span>
            </label>
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={0}
                max={100}
                step={10}
                value={completion === '' ? 0 : completion}
                onChange={(e) => setCompletion(Number(e.target.value))}
                className="flex-1 accent-blue-500"
              />
              <span className="text-sm font-bold text-gray-700 w-10 text-right">
                {completion === '' ? '—' : `${completion}%`}
              </span>
              {completion !== '' && (
                <button
                  onClick={() => setCompletion('')}
                  className="text-xs text-gray-400 hover:text-gray-600"
                >
                  clear
                </button>
              )}
            </div>
            {/* Visual bar */}
            {completion !== '' && (
              <div className="mt-1.5 h-2 bg-gray-200 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    Number(completion) === 100 ? 'bg-green-500' :
                    Number(completion) >= 50  ? 'bg-blue-500' : 'bg-yellow-400'
                  }`}
                  style={{ width: `${completion}%` }}
                />
              </div>
            )}
          </div>

          {/* Submit */}
          <button
            onClick={submitWorkLog}
            disabled={submittingLog || !selectedPreset || !logNote.trim() || (isCustom && !customStep.trim())}
            className="btn-primary w-full"
          >
            {submittingLog ? (
              <><Loader2 className="w-4 h-4 animate-spin mr-1.5" />Saving…</>
            ) : (
              <><ClipboardList className="w-4 h-4 mr-1.5" />Log This Step</>
            )}
          </button>
        </div>
      )}

      {/* ── Status Tab ───────────────────────────────────────────────────── */}
      {tab === 'status' && (
        <div className="p-4 space-y-4">
          <p className="text-xs text-gray-500">
            Current: <span className="font-medium text-gray-700">{currentStatus}</span>.
            Changing status notifies the citizen and is logged permanently.
          </p>

          {/* Status cards */}
          <div className="space-y-2">
            {STATUSES.map((s) => (
              <button
                key={s.value}
                onClick={() => setNewStatus(s.value)}
                disabled={s.value === currentStatus}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border text-left transition-all ${
                  newStatus === s.value
                    ? 'border-blue-400 bg-blue-50'
                    : s.value === currentStatus
                    ? 'border-gray-100 bg-gray-50 opacity-40 cursor-not-allowed'
                    : 'border-gray-200 hover:border-gray-300 hover:bg-gray-50'
                }`}
              >
                <div className={`w-2 h-2 rounded-full flex-shrink-0 ${
                  s.value === 'Resolved' || s.value === 'Closed'  ? 'bg-green-500' :
                  s.value === 'In Progress'                        ? 'bg-blue-500'  :
                  s.value === 'Reopened'                           ? 'bg-red-400'   :
                  'bg-gray-400'
                }`} />
                <div className="flex-1 min-w-0">
                  <p className={`text-sm font-medium ${newStatus === s.value ? 'text-blue-700' : 'text-gray-800'}`}>
                    {s.label}
                    {s.value === currentStatus && (
                      <span className="ml-2 text-xs text-gray-400">(current)</span>
                    )}
                  </p>
                  <p className="text-xs text-gray-400 truncate">{s.desc}</p>
                </div>
                {newStatus === s.value && (
                  <CheckCircle2 className="w-4 h-4 text-blue-500 flex-shrink-0" />
                )}
              </button>
            ))}
          </div>

          {/* Note */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">
              Note <span className="text-gray-400 font-normal">(optional)</span>
            </label>
            <textarea
              value={statusNote}
              onChange={(e) => setStatusNote(e.target.value)}
              rows={2}
              className="input resize-none"
              placeholder="Reason for status change…"
            />
          </div>

          {/* Submit */}
          <button
            onClick={submitStatus}
            disabled={updatingStatus || !newStatus}
            className="btn-primary w-full"
          >
            {updatingStatus ? (
              <><Loader2 className="w-4 h-4 animate-spin mr-1.5" />Updating…</>
            ) : (
              <><RefreshCw className="w-4 h-4 mr-1.5" />Update Status{newStatus ? ` → ${newStatus}` : ''}</>
            )}
          </button>
        </div>
      )}
    </div>
  )
}
