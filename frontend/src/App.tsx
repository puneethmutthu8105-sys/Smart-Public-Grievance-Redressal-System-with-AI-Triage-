import { Routes, Route, Navigate } from 'react-router-dom'
import { useAuthStore } from '@/store/authStore'

// Pages
import HomePage from '@/pages/HomePage'
import LoginPage from '@/pages/LoginPage'
import RegisterPage from '@/pages/RegisterPage'
import SubmitComplaintPage from '@/pages/SubmitComplaintPage'
import TrackTicketPage from '@/pages/TrackTicketPage'
import AdminDashboardPage from '@/pages/AdminDashboardPage'
import OfficerDashboardPage from '@/pages/OfficerDashboardPage'
import TicketDetailPage from '@/pages/TicketDetailPage'
import AuditChainPage from '@/pages/AuditChainPage'

// Route guards
function RequireRole({ role, children }: { role: string[]; children: JSX.Element }) {
  const user = useAuthStore((s) => s.user)
  if (!user) return <Navigate to="/login" replace />
  if (!role.includes(user.role)) return <Navigate to="/" replace />
  return children
}

export default function App() {
  return (
    <Routes>
      {/* Public */}
      <Route path="/" element={<HomePage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/submit" element={<SubmitComplaintPage />} />
      <Route path="/track" element={<TrackTicketPage />} />
      <Route path="/track/:ticketNumber" element={<TrackTicketPage />} />

      {/* Officer */}
      <Route
        path="/officer"
        element={
          <RequireRole role={['officer', 'admin']}>
            <OfficerDashboardPage />
          </RequireRole>
        }
      />
      <Route
        path="/officer/ticket/:ticketId"
        element={
          <RequireRole role={['officer', 'admin']}>
            <TicketDetailPage />
          </RequireRole>
        }
      />

      {/* Admin */}
      <Route
        path="/admin"
        element={
          <RequireRole role={['admin']}>
            <AdminDashboardPage />
          </RequireRole>
        }
      />

      {/* Audit chain (officer/admin only) */}
      <Route
        path="/officer/ticket/:ticketId/audit"
        element={
          <RequireRole role={['officer', 'admin']}>
            <AuditChainPage />
          </RequireRole>
        }
      />

      {/* Fallback */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
