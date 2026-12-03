/**
 * Hotspot panel for admin — shows risk zones and forecasts.
 */
import { useQuery } from '@tanstack/react-query'
import { toast } from 'react-hot-toast'
import api, { getApiErrorMessage } from '@/services/api'
import type { HotspotPrediction } from '@/services/types'
import { relativeTime } from '@/utils/format'

function RiskBar({ score }: { score: number }) {
  const pct = Math.round(score * 100)
  const color = pct >= 70 ? 'bg-red-500' : pct >= 40 ? 'bg-orange-400' : 'bg-yellow-400'
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1 bg-gray-200 rounded-full h-2">
        <div className={`${color} h-2 rounded-full transition-all`} style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs text-gray-500 w-8">{pct}%</span>
    </div>
  )
}

export default function HotspotPanel() {
  const { data: hotspots = [], refetch } = useQuery<HotspotPrediction[]>({
    queryKey: ['hotspots'],
    queryFn: () => api.get('/dashboard/hotspots').then((r) => r.data),
  })

  const computeHotspots = async () => {
    try {
      const { data } = await api.post('/dashboard/hotspots/compute')
      toast.success(data.message)
      refetch()
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Computation failed'))
    }
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-lg font-bold text-gray-900">Predictive Hotspot Detection</h2>
          <p className="text-sm text-gray-500">DBSCAN-clustered civic complaint zones with 7-day forecast</p>
        </div>
        <button onClick={computeHotspots} className="btn-primary text-sm">
          🔄 Recompute
        </button>
      </div>

      {hotspots.length === 0 && (
        <div className="card text-center py-12 text-gray-400">
          <p className="mb-3">No hotspot data yet.</p>
          <button onClick={computeHotspots} className="btn-primary text-sm">Run Analysis</button>
        </div>
      )}

      <div className="grid md:grid-cols-2 gap-4">
        {hotspots.map((h) => (
          <div key={h.id} className="card border-l-4 border-orange-400">
            <div className="flex items-start justify-between mb-2">
              <div>
                <span className="font-semibold text-gray-900">{h.category}</span>
                {h.ward && <span className="text-sm text-gray-500 ml-1">· {h.ward}</span>}
              </div>
              <span className="text-xs text-gray-400">{relativeTime(h.generated_at)}</span>
            </div>

            <div className="mb-2">
              <p className="text-xs text-gray-500 mb-1">Risk Score</p>
              <RiskBar score={h.risk_score || 0} />
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs mb-2">
              <div>
                <p className="text-gray-400">Complaints (90d)</p>
                <p className="font-bold text-gray-800 text-lg">{h.complaint_count}</p>
              </div>
              <div>
                <p className="text-gray-400">7-day Forecast</p>
                <p className="font-bold text-orange-600 text-lg">{h.predicted_volume}</p>
              </div>
            </div>

            {h.reason && (
              <p className="text-xs text-gray-600 bg-orange-50 p-2 rounded-lg leading-relaxed">
                💡 {h.reason}
              </p>
            )}

            {h.center_lat && h.center_lng && (
              <p className="text-xs text-gray-400 mt-1">
                📍 {h.center_lat.toFixed(4)}, {h.center_lng.toFixed(4)}
                {h.radius_km && ` · r=${h.radius_km}km`}
              </p>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
