/**
 * AIClassificationCard
 * Shows the AI analysis result for a ticket:
 *   - Category, priority, urgency score with visual confidence bar
 *   - Sentiment indicator
 *   - Safety/location flags
 *   - Reasoning text
 *   - Admin override button
 */
import { useState } from 'react'
import { Zap, AlertTriangle, MapPin, ThumbsUp, ThumbsDown, Meh, Angry, Edit2, RefreshCw } from 'lucide-react'
import { toast } from 'react-hot-toast'
import api from '@/services/api'
import { priorityBadge } from '@/utils/format'
import { useAuthStore } from '@/store/authStore'
import AIOverrideModal from './AIOverrideModal'

interface AIData {
  category?: string
  department?: string
  priority?: string
  urgency_score?: number
  reasoning?: string
  sentiment?: string
  affected_estimate?: string
  location_sensitive?: boolean
  safety_risk?: boolean
}

interface Props {
  ticketId: number
  aiData: AIData | null
  aiOverride?: boolean
  onUpdated?: () => void
}

const SENTIMENT_CONFIG = {
  Angry:      { icon: <Angry className="w-4 h-4" />,     color: 'text-red-600 bg-red-50',    label: 'Angry' },
  Frustrated: { icon: <ThumbsDown className="w-4 h-4" />, color: 'text-orange-600 bg-orange-50', label: 'Frustrated' },
  Neutral:    { icon: <Meh className="w-4 h-4" />,       color: 'text-gray-600 bg-gray-100',  label: 'Neutral' },
  Positive:   { icon: <ThumbsUp className="w-4 h-4" />,  color: 'text-green-600 bg-green-50', label: 'Positive' },
}

export default function AIClassificationCard({ ticketId, aiData, aiOverride, onUpdated }: Props) {
  const user = useAuthStore((s) => s.user)
  const [showOverride, setShowOverride] = useState(false)
  const [reclassifying, setReclassifying] = useState(false)

  if (!aiData) {
    return (
      <div className="card border border-dashed border-purple-200 bg-purple-50/40">
        <div className="flex items-center gap-2 text-purple-500 text-sm">
          <Zap className="w-4 h-4 animate-pulse" />
          AI classification in progress…
        </div>
      </div>
    )
  }

  const urgency = aiData.urgency_score ?? 50
  const urgencyColor = urgency >= 80 ? 'bg-red-500' : urgency >= 60 ? 'bg-orange-400' : urgency >= 40 ? 'bg-yellow-400' : 'bg-green-400'
  const sentiment = aiData.sentiment as keyof typeof SENTIMENT_CONFIG
  const sentimentCfg = SENTIMENT_CONFIG[sentiment] || SENTIMENT_CONFIG.Neutral

  const handleReclassify = async () => {
    if (!confirm('Force re-run AI classification on this ticket? Current values will be overwritten.')) return
    setReclassifying(true)
    try {
      await api.post(`/tickets/${ticketId}/reclassify`)
      toast.success('Reclassification started — refresh in a moment')
      onUpdated?.()
    } catch {
      toast.error('Reclassification failed')
    } finally {
      setReclassifying(false)
    }
  }

  return (
    <>
      <div className="card border border-purple-200 bg-gradient-to-br from-purple-50 to-white">
        {/* Header */}
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 bg-purple-600 rounded-lg flex items-center justify-center">
              <Zap className="w-4 h-4 text-white" />
            </div>
            <span className="font-semibold text-gray-800">AI Analysis</span>
            {aiOverride && (
              <span className="text-xs bg-orange-100 text-orange-700 px-2 py-0.5 rounded-full">
                ⚙️ Overridden
              </span>
            )}
          </div>
          {user?.role === 'admin' && (
            <div className="flex gap-1">
              <button
                onClick={handleReclassify}
                disabled={reclassifying}
                className="text-xs text-purple-600 hover:text-purple-800 p-1.5 rounded-lg hover:bg-purple-50"
                title="Force reclassify"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${reclassifying ? 'animate-spin' : ''}`} />
              </button>
              <button
                onClick={() => setShowOverride(true)}
                className="text-xs text-purple-600 hover:text-purple-800 p-1.5 rounded-lg hover:bg-purple-50"
                title="Override AI decision"
              >
                <Edit2 className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Urgency score bar */}
        <div className="mb-3">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs text-gray-500">Urgency Score</span>
            <span className="text-sm font-bold text-gray-800">{urgency}/100</span>
          </div>
          <div className="h-2.5 bg-gray-200 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${urgencyColor}`}
              style={{ width: `${urgency}%` }}
            />
          </div>
        </div>

        {/* Metadata grid */}
        <div className="grid grid-cols-2 gap-2 mb-3">
          <div className="bg-white rounded-xl p-2.5 border border-gray-100">
            <p className="text-xs text-gray-400 mb-0.5">Priority</p>
            {aiData.priority && (
              <span className={priorityBadge(aiData.priority)}>{aiData.priority}</span>
            )}
          </div>
          <div className="bg-white rounded-xl p-2.5 border border-gray-100">
            <p className="text-xs text-gray-400 mb-0.5">Sentiment</p>
            <span className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full font-medium ${sentimentCfg.color}`}>
              {sentimentCfg.icon}
              {sentimentCfg.label}
            </span>
          </div>
          <div className="bg-white rounded-xl p-2.5 border border-gray-100">
            <p className="text-xs text-gray-400 mb-0.5">Category</p>
            <p className="text-sm font-medium text-gray-800">{aiData.category || '—'}</p>
          </div>
          <div className="bg-white rounded-xl p-2.5 border border-gray-100">
            <p className="text-xs text-gray-400 mb-0.5">Affected</p>
            <p className="text-sm font-medium text-gray-800">{aiData.affected_estimate || '—'}</p>
          </div>
        </div>

        {/* Flags */}
        {(aiData.safety_risk || aiData.location_sensitive) && (
          <div className="flex gap-2 mb-3">
            {aiData.safety_risk && (
              <div className="flex items-center gap-1 text-xs bg-red-50 text-red-700 px-2 py-1 rounded-full border border-red-200">
                <AlertTriangle className="w-3 h-3" />
                Safety Risk
              </div>
            )}
            {aiData.location_sensitive && (
              <div className="flex items-center gap-1 text-xs bg-blue-50 text-blue-700 px-2 py-1 rounded-full border border-blue-200">
                <MapPin className="w-3 h-3" />
                Location Sensitive
              </div>
            )}
          </div>
        )}

        {/* Reasoning */}
        {aiData.reasoning && (
          <div className="bg-white rounded-xl p-3 border border-gray-100">
            <p className="text-xs text-gray-400 mb-1">AI Reasoning</p>
            <p className="text-sm text-gray-700 leading-relaxed">{aiData.reasoning}</p>
          </div>
        )}

        {/* Department */}
        {aiData.department && (
          <p className="text-xs text-gray-400 mt-2">
            Routed to: <span className="text-gray-600 font-medium">{aiData.department}</span>
          </p>
        )}
      </div>

      {/* Override modal */}
      {showOverride && (
        <AIOverrideModal
          ticketId={ticketId}
          currentCategory={aiData.category}
          currentPriority={aiData.priority}
          onClose={() => setShowOverride(false)}
          onSaved={() => { setShowOverride(false); onUpdated?.() }}
        />
      )}
    </>
  )
}
