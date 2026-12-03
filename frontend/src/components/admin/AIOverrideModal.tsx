/**
 * AIOverrideModal
 * Admin modal to override the AI classification on a ticket.
 * Every override is logged server-side with a mandatory reason field.
 *
 * Props:
 *   ticketId        – numeric ticket ID
 *   currentCategory – current category from AI
 *   currentPriority – current priority from AI
 *   onClose         – called on cancel / backdrop click
 *   onSaved         – called after a successful save (closes modal + triggers refresh)
 */
import { useState, useEffect, useRef } from 'react'
import { X, AlertTriangle, Loader2, ChevronDown } from 'lucide-react'
import { toast } from 'react-hot-toast'
import api, { getApiErrorMessage } from '@/services/api'

const CATEGORIES = [
  'Pothole',
  'Street Light',
  'Drainage',
  'Garbage',
  'Water Supply',
  'Encroachment',
  'Noise',
  'Air Quality',
  'Stray Animals',
  'Road Damage',
  'Sewage',
  'Tree Hazard',
  'Traffic',
  'Other',
]

const PRIORITIES = ['Critical', 'High', 'Medium', 'Low']

interface Department {
  id: number
  name: string
}

interface Props {
  ticketId: number
  currentCategory?: string
  currentPriority?: string
  onClose: () => void
  onSaved: () => void
}

export default function AIOverrideModal({
  ticketId,
  currentCategory,
  currentPriority,
  onClose,
  onSaved,
}: Props) {
  const [category, setCategory] = useState(currentCategory || '')
  const [priority, setPriority] = useState(currentPriority || 'Medium')
  const [departmentId, setDepartmentId] = useState<number | ''>('')
  const [reason, setReason] = useState('')
  const [departments, setDepartments] = useState<Department[]>([])
  const [saving, setSaving] = useState(false)
  const backdropRef = useRef<HTMLDivElement>(null)

  // Load departments for re-routing
  useEffect(() => {
    api.get('/dashboard/departments')
      .then((r) => setDepartments(r.data))
      .catch((error: unknown) => toast.error(getApiErrorMessage(error, 'Could not load departments')))
  }, [])

  // Close on Escape key
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  const handleSave = async () => {
    if (!reason.trim()) {
      toast.error('A reason is required for every AI override')
      return
    }
    setSaving(true)
    try {
      await api.patch(`/tickets/${ticketId}/override`, {
        category: category || undefined,
        priority: priority || undefined,
        department_id: departmentId || undefined,
        reason: reason.trim(),
      })
      toast.success('Override saved — audit log updated')
      onSaved()
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Override failed'))
    } finally {
      setSaving(false)
    }
  }

  // Close on backdrop click
  const handleBackdrop = (e: React.MouseEvent) => {
    if (e.target === backdropRef.current) onClose()
  }

  return (
    <div
      ref={backdropRef}
      onClick={handleBackdrop}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4"
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-md"
        role="dialog"
        aria-modal="true"
        aria-labelledby="override-title"
      >
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-gray-100">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-orange-100 rounded-xl flex items-center justify-center">
              <AlertTriangle className="w-4 h-4 text-orange-600" />
            </div>
            <div>
              <h2 id="override-title" className="font-semibold text-gray-900">
                Override AI Decision
              </h2>
              <p className="text-xs text-gray-400">Ticket #{ticketId} · change is logged</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 p-1.5 rounded-lg hover:bg-gray-100"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {/* Category */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">
              Category
            </label>
            <div className="relative">
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="input pr-8 appearance-none"
              >
                <option value="">— keep current ({currentCategory || 'none'}) —</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-3 w-4 h-4 text-gray-400" />
            </div>
          </div>

          {/* Priority */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">
              Priority
            </label>
            <div className="grid grid-cols-4 gap-2">
              {PRIORITIES.map((p) => (
                <button
                  key={p}
                  onClick={() => setPriority(p)}
                  className={`text-sm py-2 rounded-xl border font-medium transition-colors ${
                    priority === p
                      ? p === 'Critical'
                        ? 'bg-red-600 border-red-600 text-white'
                        : p === 'High'
                        ? 'bg-orange-500 border-orange-500 text-white'
                        : p === 'Medium'
                        ? 'bg-yellow-500 border-yellow-500 text-white'
                        : 'bg-green-500 border-green-500 text-white'
                      : 'border-gray-200 text-gray-600 hover:border-gray-300'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          {/* Re-route department (optional) */}
          {departments.length > 0 && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">
                Re-route to Department <span className="text-gray-400 font-normal">(optional)</span>
              </label>
              <div className="relative">
                <select
                  value={departmentId}
                  onChange={(e) => setDepartmentId(e.target.value ? Number(e.target.value) : '')}
                  className="input pr-8 appearance-none"
                >
                  <option value="">— keep current —</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-3 w-4 h-4 text-gray-400" />
              </div>
            </div>
          )}

          {/* Reason — mandatory */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">
              Reason <span className="text-red-500">*</span>
            </label>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              maxLength={500}
              placeholder="Explain why you are overriding the AI decision…"
              className="input resize-none"
            />
            <p className="text-xs text-gray-400 text-right mt-0.5">{reason.length}/500</p>
          </div>

          {/* Warning banner */}
          <div className="bg-orange-50 border border-orange-200 rounded-xl p-3 text-xs text-orange-700 flex gap-2">
            <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
            <span>
              This override will be permanently recorded in the audit trail with your name,
              timestamp, and the reason provided.
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className="flex gap-2 p-5 border-t border-gray-100">
          <button onClick={onClose} className="btn-secondary flex-1">
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={saving || !reason.trim()}
            className="btn-primary flex-1"
          >
            {saving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
                Saving…
              </>
            ) : (
              'Save Override'
            )}
          </button>
        </div>
      </div>
    </div>
  )
}
