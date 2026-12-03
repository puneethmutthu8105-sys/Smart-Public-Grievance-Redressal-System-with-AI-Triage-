/**
 * Axios API client with JWT interceptor and automatic refresh.
 */
import axios from 'axios'
import { useAuthStore } from '@/store/authStore'

interface ApiErrorResponse {
  detail?: unknown
}

export function getApiErrorDetail(error: unknown): unknown {
  if (!axios.isAxiosError<ApiErrorResponse>(error)) return undefined
  return error.response?.data?.detail
}

export function getApiErrorMessage(error: unknown, fallback: string): string {
  const detail = getApiErrorDetail(error)
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) {
    const firstError = detail.find((item): item is { loc: unknown[]; msg: string } => {
      if (typeof item !== 'object' || item === null || !('loc' in item) || !('msg' in item)) {
        return false
      }
      return Array.isArray(item.loc) && typeof item.msg === 'string'
    })
    if (firstError) {
      const field = firstError.loc[firstError.loc.length - 1]
      return typeof field === 'string'
        ? `${field}: ${firstError.msg}`
        : firstError.msg
    }
  }
  return fallback
}

const api = axios.create({
  baseURL: '/api/v1',
  timeout: 30_000,
})

// Request interceptor — attach Bearer token
api.interceptors.request.use((config) => {
  const user = useAuthStore.getState().user
  if (user?.access_token) {
    config.headers.Authorization = `Bearer ${user.access_token}`
  }
  return config
})

// Response interceptor — handle 401 and attempt token refresh
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config
    if (error.response?.status === 401 && !original._retry) {
      original._retry = true
      const user = useAuthStore.getState().user
      if (user?.refresh_token) {
        try {
          const { data } = await axios.post('/api/v1/auth/refresh', {
            refresh_token: user.refresh_token,
          })
          useAuthStore.getState().setUser({ ...user, ...data })
          original.headers.Authorization = `Bearer ${data.access_token}`
          return api(original)
        } catch {
          useAuthStore.getState().logout()
        }
      }
    }
    return Promise.reject(error)
  }
)

export default api
