/**
 * BulkAssignModal
 * Admin modal to assign multiple selected tickets to an officer in one action.
 * Shows a dropdown of available officers (role = officer or admin).
 */
import { useState, useEffect } from 'react'
import { Users, Loader2, X } from 'lucide-react'
import { toast } from 'react-hot-toast'
import api, { getApiErrorMessage } from '@/services/api'

interface Officer {
  id: number
  full_name: string
  email: string
  role: string
  ward?: string
}

interface Props {
  ticketIds: number[]
  onClose: () => void
  onDone: () => void
}

export default function BulkAssignModal({ ticketIds, onClose, onDone }: Props) {
  const [officers, setOfficers] = useState<Officer[]>([])
  const [selectedOfficer, setSelectedOfficer] = useState<number | ''>('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [progress, setProgress] = useState(0)

  useEffect(() => {
    api.get('/auth/officers')
      .then((r) => setOfficers(r.data))
      .catch((error: unknown) => toast.error(getApiErrorMessage(error, 'Could not load officers')))
  }, [])

  const handleAssign = async () => {
    if (!selectedOfficer) {
      toast.error('Please select an officer')
      return
    }
    setSaving(true)
    let success = 0
    let failed = 0
    let completed = 0

    for (const ticketId of ticketIds) {
      try {
        await api.patch(`/tickets/${ticketId}/assign`, {
          officer_id: selectedOfficer,
          note: note || undefined,
        })
        success++
      } catch {
        failed++
      }
      completed++
      setProgress(Math.round((completed / ticketIds.length) * 100))
    }

    setSaving(false)
    if (success > 0) {
      toast.success(`${success}/${ticketIds.length} tickets assigned`)
      onDone()
    }
    if (failed > 0) toast.error(`${failed} ticket assignment${failed === 1 ? '' : 's'} failed`)
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm">
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-gray-100">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-blue-100 rounded-xl flex items-center justify-center">
              <Users className="w-4 h-4 text-blue-600" />
            </div>
            <div>
              <h2 className="font-semibold text-gray-900">Bulk Assign</h2>
              <p className="text-xs text-gray-400">{ticketIds.length} tickets selected</p>
            </div>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">
              Assign to Officer <span className="text-red-500">*</span>
            </label>
            <select
              value={selectedOfficer}
              onChange={(e) => setSelectedOfficer(e.target.value ? Number(e.target.value) : '')}
              className="input"
            >
              <option value="">Select officer…</option>
              {officers.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.full_name} {o.ward ? `(${o.ward})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">
              Note <span className="text-gray-400 font-normal">(optional)</span>
            </label>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              className="input resize-none"
              placeholder="Assignment note…"
            />
          </div>

          {/* Progress bar during save */}
          {saving && (
            <div>
              <div className="flex items-center justify-between mb-1 text-xs text-gray-500">
                <span>Assigning…</span>
                <span>{progress}%</span>
              </div>
              <div className="h-2 bg-gray-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-blue-500 rounded-full transition-all duration-300"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex gap-2 p-5 border-t border-gray-100">
          <button onClick={onClose} className="btn-secondary flex-1" disabled={saving}>
            Cancel
          </button>
          <button onClick={handleAssign} disabled={saving || !selectedOfficer} className="btn-primary flex-1">
            {saving ? (
              <><Loader2 className="w-4 h-4 animate-spin mr-1.5" />Assigning…</>
            ) : (
              `Assign ${ticketIds.length} Tickets`
            )}
          </button>
        </div>
      </div>
    </div>
  )
}
