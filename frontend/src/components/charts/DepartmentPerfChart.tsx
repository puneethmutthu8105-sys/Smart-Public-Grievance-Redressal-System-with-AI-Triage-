import { BarChart, Bar, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer, CartesianGrid } from 'recharts'
import type { DepartmentPerf } from '@/services/types'

export default function DepartmentPerfChart({ data }: { data: DepartmentPerf[] }) {
  const chartData = data.map((d) => ({
    name: d.department.split(' ').slice(0, 2).join(' '), // shorten
    Total: d.total,
    Resolved: d.resolved,
    'SLA Breach %': Math.round(d.sla_breach_rate * 100),
    fullName: d.department,
    avgHours: d.avg_hours,
  }))

  return (
    <div className="card">
      <h3 className="font-medium text-gray-800 mb-4">Department Performance</h3>
      <ResponsiveContainer width="100%" height={280}>
        <BarChart data={chartData} margin={{ top: 5, right: 10, left: -20, bottom: 60 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
          <XAxis dataKey="name" tick={{ fontSize: 11 }} angle={-30} textAnchor="end" />
          <YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
          <Tooltip
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null
              const d = payload[0].payload
              return (
                <div className="bg-white border border-gray-200 rounded-xl p-3 text-xs shadow-lg">
                  <p className="font-medium mb-1">{d.fullName}</p>
                  <p>Total: {d.Total}</p>
                  <p>Resolved: {d.Resolved}</p>
                  <p>SLA Breach: {d['SLA Breach %']}%</p>
                  {d.avgHours && <p>Avg Resolution: {d.avgHours}h</p>}
                </div>
              )
            }}
          />
          <Legend iconType="square" wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="Total" fill="#3b82f6" radius={[4, 4, 0, 0]} />
          <Bar dataKey="Resolved" fill="#10b981" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
