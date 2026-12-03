import { Link, useNavigate } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'react-hot-toast'
import api, { getApiErrorMessage } from '@/services/api'
import { useAuthStore } from '@/store/authStore'
import Navbar from '@/components/common/Navbar'

const schema = z.object({
  email: z.string().email('Invalid email'),
  password: z.string().min(1, 'Password required'),
})
type FormValues = z.infer<typeof schema>

export default function LoginPage() {
  const navigate = useNavigate()
  const setUser = useAuthStore((s) => s.setUser)
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<FormValues>({
    resolver: zodResolver(schema),
  })

  const onSubmit = async (data: FormValues) => {
    try {
      const res = await api.post('/auth/login', data)
      setUser(res.data)
      toast.success(`Welcome, ${res.data.full_name}!`)
      if (res.data.role === 'admin') navigate('/admin')
      else if (res.data.role === 'officer') navigate('/officer')
      else navigate('/')
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Login failed'))
    }
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <Navbar />
      <div className="flex items-center justify-center min-h-[calc(100vh-64px)] px-4">
        <div className="card max-w-md w-full">
          <h1 className="text-2xl font-bold text-gray-900 mb-6">Sign In</h1>
          <p className="text-sm text-gray-500 -mt-4 mb-5">
            Citizens, officers, and administrators sign in here with their account credentials.
          </p>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div>
              <label className="label">Email</label>
              <input {...register('email')} type="email" className="input" placeholder="your@email.com" />
              {errors.email && <p className="text-red-500 text-xs mt-1">{errors.email.message}</p>}
            </div>
            <div>
              <label className="label">Password</label>
              <input {...register('password')} type="password" className="input" placeholder="••••••••" />
              {errors.password && <p className="text-red-500 text-xs mt-1">{errors.password.message}</p>}
            </div>
            <button type="submit" className="btn-primary w-full" disabled={isSubmitting}>
              {isSubmitting ? 'Signing in…' : 'Sign In'}
            </button>
          </form>
          <p className="mt-4 text-sm text-gray-600 text-center">
            Don't have an account?{' '}
            <Link to="/register" className="text-primary-600 hover:underline">Register</Link>
          </p>
          <div className="mt-4 p-3 bg-blue-50 rounded-lg text-xs text-blue-700">
            <strong>Demo credentials:</strong><br />
            Admin: admin@bbmp.gov.in / Admin@123<br />
            Officer: officer1@bbmp.gov.in / Officer@123
          </div>
        </div>
      </div>
    </div>
  )
}
