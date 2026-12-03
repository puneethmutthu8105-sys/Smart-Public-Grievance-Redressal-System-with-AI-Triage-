import { Link } from 'react-router-dom'
import { AlertCircle, MapPin, Shield, TrendingUp, Zap } from 'lucide-react'
import { useAuthStore } from '@/store/authStore'
import Navbar from '@/components/common/Navbar'

export default function HomePage() {
  const user = useAuthStore((s) => s.user)

  return (
    <div className="min-h-screen bg-gradient-to-b from-primary-900 to-primary-700">
      <Navbar />

      {/* Hero */}
      <section className="text-white py-20 px-4 text-center">
        <div className="max-w-3xl mx-auto">
          <div className="inline-flex items-center gap-2 bg-white/20 px-4 py-2 rounded-full text-sm mb-6">
            <Zap className="w-4 h-4" />
            AI-Powered Civic Grievance System
          </div>
          <h1 className="text-4xl md:text-5xl font-bold mb-4 leading-tight">
            Your City Listens.<br />
            <span className="text-primary-200">We Act.</span>
          </h1>
          <p className="text-primary-100 text-lg mb-8 max-w-xl mx-auto">
            Report civic issues with photo evidence. AI classifies, prioritises,
            and routes your complaint to the right department in seconds.
          </p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center">
            <Link to="/submit" className="btn-primary bg-white text-primary-700 hover:bg-primary-50 text-base px-8 py-3">
              Report an Issue
            </Link>
            <Link to="/track" className="btn-secondary border-white text-white hover:bg-white/10 text-base px-8 py-3">
              Track My Complaint
            </Link>
          </div>
        </div>
      </section>

      {/* Features */}
      <section className="bg-white py-16 px-4">
        <div className="max-w-5xl mx-auto">
          <h2 className="text-2xl font-bold text-center text-gray-800 mb-10">How It Works</h2>
          <div className="grid md:grid-cols-4 gap-6">
            {[
              { icon: <MapPin className="w-6 h-6" />, title: "Geo-Tagged Photo", desc: "Capture photo + GPS in one tap. Location verified automatically." },
              { icon: <Zap className="w-6 h-6" />, title: "AI Triage", desc: "LLM classifies category, priority, and routes to correct department instantly." },
              { icon: <Shield className="w-6 h-6" />, title: "Live Tracking", desc: "Track your complaint status in real-time. Get notified on every update." },
              { icon: <TrendingUp className="w-6 h-6" />, title: "Hotspot Alerts", desc: "Predictive analytics flag high-risk zones before problems escalate." },
            ].map((f) => (
              <div key={f.title} className="text-center p-4">
                <div className="inline-flex items-center justify-center w-12 h-12 bg-primary-100 text-primary-600 rounded-xl mb-3">
                  {f.icon}
                </div>
                <h3 className="font-semibold text-gray-800 mb-1">{f.title}</h3>
                <p className="text-gray-500 text-sm">{f.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="bg-primary-50 py-12 px-4 text-center">
        <div className="max-w-xl mx-auto">
          <AlertCircle className="w-10 h-10 text-primary-600 mx-auto mb-4" />
          <h2 className="text-xl font-bold mb-2">See a problem? Fix it together.</h2>
          <p className="text-gray-600 mb-6 text-sm">
            Your complaint goes directly to the responsible department.
            Officers are held accountable with SLA timers and AI-verified resolution.
          </p>
          {user ? (
            <Link to={user.role === 'admin' ? '/admin' : user.role === 'officer' ? '/officer' : '/submit'}
              className="btn-primary text-base px-8 py-3">
              Go to Dashboard
            </Link>
          ) : (
            <Link to="/submit" className="btn-primary text-base px-8 py-3">
              Submit a Complaint
            </Link>
          )}
        </div>
      </section>
    </div>
  )
}
