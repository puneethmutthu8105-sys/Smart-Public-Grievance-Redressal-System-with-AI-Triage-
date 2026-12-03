import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { UserPlus, RefreshCw } from 'lucide-react'
import { toast } from 'react-hot-toast'
import api, { getApiErrorMessage } from '@/services/api'

interface Officer {
  id: number
  full_name: string
  email: string
  ward?: string
  is_active: boolean
}

const emptyForm = {
  full_name: '',
  email: '',
  phone: '',
  ward: '',
  password: '',
}

export default function OfficerManagementPanel() {
  const queryClient = useQueryClient()
  const [form, setForm] = useState(emptyForm)
  const [saving, setSaving] = useState(false)
  const { data: officers = [], isLoading, isError, refetch } = useQuery<Officer[]>({
    queryKey: ['officers'],
    queryFn: () => api.get('/auth/officers').then((response) => response.data),
  })

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSaving(true)
    try {
      await api.post('/auth/officers', { ...form, role: 'officer' })
      toast.success('Officer account created. They can now sign in.')
      setForm(emptyForm)
      await queryClient.invalidateQueries({ queryKey: ['officers'] })
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Could not create officer account'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] gap-6">
      <section className="card">
        <div className="flex items-center gap-2 mb-4">
          <UserPlus className="w-5 h-5 text-primary-600" />
          <h2 className="text-lg font-semibold text-gray-900">Create Officer Account</h2>
        </div>
        <p className="text-sm text-gray-500 mb-5">
          Officer accounts are created by an administrator. The officer can sign in using the
          email and password you provide.
        </p>
        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="label" htmlFor="officer-name">Full name</label>
            <input
              id="officer-name"
              className="input"
              autoComplete="name"
              required
              minLength={2}
              value={form.full_name}
              onChange={(event) => setForm({ ...form, full_name: event.target.value })}
            />
          </div>
          <div>
            <label className="label" htmlFor="officer-email">Email</label>
            <input
              id="officer-email"
              className="input"
              type="email"
              autoComplete="email"
              required
              value={form.email}
              onChange={(event) => setForm({ ...form, email: event.target.value })}
            />
          </div>
          <div>
            <label className="label" htmlFor="officer-phone">Phone (optional)</label>
            <input
              id="officer-phone"
              className="input"
              type="tel"
              autoComplete="tel"
              value={form.phone}
              onChange={(event) => setForm({ ...form, phone: event.target.value })}
            />
          </div>
          <div>
            <label className="label" htmlFor="officer-ward">Ward (optional)</label>
            <input
              id="officer-ward"
              className="input"
              value={form.ward}
              onChange={(event) => setForm({ ...form, ward: event.target.value })}
            />
          </div>
          <div>
            <label className="label" htmlFor="officer-password">Temporary password</label>
            <input
              id="officer-password"
              className="input"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={form.password}
              onChange={(event) => setForm({ ...form, password: event.target.value })}
            />
            <p className="text-xs text-gray-500 mt-1">At least 8 characters. Share it securely.</p>
          </div>
          <button type="submit" className="btn-primary w-full" disabled={saving}>
            {saving ? 'Creating account…' : 'Create Officer'}
          </button>
        </form>
        <p className="text-sm text-gray-500 mt-4">
          Sign in at <Link to="/login" className="text-primary-600 hover:underline">the standard login page</Link>.
        </p>
      </section>

      <section className="card">
        <div className="flex items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">Officers</h2>
            <p className="text-sm text-gray-500">{officers.length} active accounts</p>
          </div>
          <button
            type="button"
            className="btn-secondary p-2"
            onClick={() => refetch()}
            aria-label="Refresh officer list"
            title="Refresh"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>

        {isError ? (
          <div className="text-center py-8">
            <p className="text-sm text-red-600">Could not load officers.</p>
            <button type="button" className="btn-secondary mt-3" onClick={() => refetch()}>
              Try again
            </button>
          </div>
        ) : isLoading ? (
          <p className="text-sm text-gray-500 py-8 text-center">Loading officers…</p>
        ) : officers.length === 0 ? (
          <p className="text-sm text-gray-500 py-8 text-center">No officer accounts yet.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {officers.map((officer) => (
              <li key={officer.id} className="py-3 first:pt-0 last:pb-0">
                <p className="font-medium text-gray-900">{officer.full_name}</p>
                <p className="text-sm text-gray-500">{officer.email}</p>
                {officer.ward && <p className="text-xs text-gray-400 mt-1">{officer.ward}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
