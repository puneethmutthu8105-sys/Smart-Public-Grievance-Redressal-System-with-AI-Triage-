import { AreaChart, Area, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer, CartesianGrid } from 'recharts'
import type { ResolutionTrendPoint } from '@/services/types'

export default function ResolutionTrendChart({ data }: { data: ResolutionTrendPoint[] }) {
  return (
    <div className="card">
      <h3 className="font-medium text-gray-800 mb-4">Submission vs Resolution Trend</h3>
      <ResponsiveContainer width="100%" height={260}>
        <AreaChart data={data} margin={{ top: 5, right: 10, left: -20, bottom: 5 }}>
          <defs>
            <linearGradient id="colorSubmit" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.3} />
              <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
            </linearGradient>
            <linearGradient id="colorResolve" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
              <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
          <XAxis dataKey="date" tick={{ fontSize: 11 }} tickLine={false} />
          <YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
          <Tooltip />
          <Legend iconType="line" wrapperStyle={{ fontSize: 12 }} />
          <Area type="monotone" dataKey="submitted" stroke="#3b82f6" fill="url(#colorSubmit)" strokeWidth={2} name="Submitted" />
          <Area type="monotone" dataKey="resolved" stroke="#10b981" fill="url(#colorResolve)" strokeWidth={2} name="Resolved" />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}
