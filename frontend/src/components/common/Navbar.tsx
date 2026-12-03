import { Link, useNavigate } from 'react-router-dom'
import { Menu, X, LogOut } from 'lucide-react'
import { useState } from 'react'
import { useAuthStore } from '@/store/authStore'
import { toast } from 'react-hot-toast'

export default function Navbar() {
  const user = useAuthStore((s) => s.user)
  const logout = useAuthStore((s) => s.logout)
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)

  const handleLogout = () => {
    logout()
    toast.success('Logged out')
    navigate('/')
  }

  return (
    <nav className="bg-primary-900 text-white px-4 py-3 sticky top-0 z-40">
      <div className="max-w-7xl mx-auto flex items-center justify-between">
        <Link to="/" className="font-bold text-lg tracking-tight">
          🏛 Grievance System
        </Link>

        {/* Desktop nav */}
        <div className="hidden md:flex items-center gap-4 text-sm">
          <Link to="/submit" className="hover:text-primary-200 transition-colors">Report Issue</Link>
          <Link to="/track" className="hover:text-primary-200 transition-colors">Track</Link>
          {user ? (
            <>
              {user.role === 'admin' && (
                <Link to="/admin" className="hover:text-primary-200 transition-colors">Admin</Link>
              )}
              {(user.role === 'officer' || user.role === 'admin') && (
                <Link to="/officer" className="hover:text-primary-200 transition-colors">Dashboard</Link>
              )}
              <div className="flex items-center gap-2 ml-2">
                <span className="text-primary-200 text-xs">{user.full_name}</span>
                <button onClick={handleLogout} className="text-primary-300 hover:text-white">
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            </>
          ) : (
            <>
              <Link to="/login" className="hover:text-primary-200">Login</Link>
              <Link to="/register" className="bg-white text-primary-800 px-3 py-1 rounded-lg hover:bg-primary-50 font-medium">
                Register
              </Link>
            </>
          )}
        </div>

        {/* Mobile hamburger */}
        <button className="md:hidden" onClick={() => setOpen(!open)}>
          {open ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
        </button>
      </div>

      {/* Mobile menu */}
      {open && (
        <div className="md:hidden mt-2 border-t border-primary-700 pt-2 pb-1 space-y-1 text-sm">
          <Link to="/submit" className="block px-3 py-2 hover:bg-primary-800 rounded-lg" onClick={() => setOpen(false)}>Report Issue</Link>
          <Link to="/track" className="block px-3 py-2 hover:bg-primary-800 rounded-lg" onClick={() => setOpen(false)}>Track</Link>
          {user ? (
            <>
              {user.role === 'admin' && (
                <Link to="/admin" className="block px-3 py-2 hover:bg-primary-800 rounded-lg" onClick={() => setOpen(false)}>Admin Dashboard</Link>
              )}
              <Link to="/officer" className="block px-3 py-2 hover:bg-primary-800 rounded-lg" onClick={() => setOpen(false)}>My Tickets</Link>
              <button onClick={handleLogout} className="block w-full text-left px-3 py-2 hover:bg-primary-800 rounded-lg text-red-300">
                Logout
              </button>
            </>
          ) : (
            <>
              <Link to="/login" className="block px-3 py-2 hover:bg-primary-800 rounded-lg" onClick={() => setOpen(false)}>Login</Link>
              <Link to="/register" className="block px-3 py-2 hover:bg-primary-800 rounded-lg" onClick={() => setOpen(false)}>Register</Link>
            </>
          )}
        </div>
      )}
    </nav>
  )
}
