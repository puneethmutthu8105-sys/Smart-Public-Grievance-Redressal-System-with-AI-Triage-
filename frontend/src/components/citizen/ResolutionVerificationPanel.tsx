/**
 * ResolutionVerificationPanel
 * Officer view on a ticket detail page.
 *
 * Flow:
 *   1. Officer picks "In Progress" → uploads an after-photo with live geo-tag.
 *   2. Backend runs AI vision comparison (before vs after).
 *   3. Panel shows the AI result: resolved / needs_review + confidence.
 *   4. If the ticket is Resolved, citizen gets a confirm/reject prompt.
 *
 * Props:
 *   ticketId        – numeric ticket ID
 *   ticketNumber    – human-readable ticket number
 *   ticketStatus    – current status string
 *   ticketLat/Lng   – original complaint location
 *   onUpdated       – called after a successful upload or citizen verification
 */
import { useState, useRef, useCallback, useEffect } from 'react'
import { Camera, CheckCircle2, XCircle, Loader2, AlertTriangle, Upload, MapPin, Info } from 'lucide-react'
import { toast } from 'react-hot-toast'
import api, { getApiErrorMessage } from '@/services/api'
import { useAuthStore } from '@/store/authStore'

// ── Types ────────────────────────────────────────────────────────────────────

interface VisionResult {
  issue_resolved: boolean
  confidence: number  // 0–1
  explanation: string
  needs_review?: boolean
}

interface ResolutionCheck {
  issue_resolved?: boolean
  confidence?: number
  explanation?: string
  needs_review?: boolean
}

interface Props {
  ticketId: number
  ticketNumber: string
  ticketStatus: string
  ticketLat?: number
  ticketLng?: number
  resolutionNote?: string
  resolutionVerified?: boolean
  citizenVerified?: boolean
  aiVisionResult?: ResolutionCheck | null
  onUpdated: () => void
}

// Confidence thresholds
const HIGH_CONFIDENCE = 0.75

// ── Component ────────────────────────────────────────────────────────────────

export default function ResolutionVerificationPanel({
  ticketId,
  ticketNumber,
  ticketStatus,
  ticketLat,
  ticketLng,
  resolutionNote,
  resolutionVerified,
  citizenVerified,
  aiVisionResult,
  onUpdated,
}: Props) {
  const user = useAuthStore((s) => s.user)
  const videoRef   = useRef<HTMLVideoElement>(null)
  const canvasRef  = useRef<HTMLCanvasElement>(null)
  const streamRef  = useRef<MediaStream | null>(null)

  const [cameraOpen, setCameraOpen]       = useState(false)
  const [capturedBlob, setCapturedBlob]   = useState<Blob | null>(null)
  const [capturedPreview, setCapturedPreview] = useState<string | null>(null)
  const [capturedGPS, setCapturedGPS]     = useState<{ lat: number; lng: number; accuracy: number } | null>(null)
  const [capturedTs, setCapturedTs]       = useState<string | null>(null)
  const [gpsLoading, setGpsLoading]       = useState(false)
  const [gpsError, setGpsError]           = useState<string | null>(null)
  const [cameraError, setCameraError]       = useState<string | null>(null)
  const [note, setNote]                   = useState(resolutionNote || '')
  const [uploading, setUploading]         = useState(false)
  const [rejectionReason, setRejectionReason] = useState('')
  const [verifying, setVerifying]         = useState(false)

  // ── Camera helpers ─────────────────────────────────────────────────────────

  const openCamera = useCallback(async () => {
    setGpsError(null)
    setCameraError(null)
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera access is not available in this browser. Use HTTPS or localhost and check browser permissions.')
      return
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      })
      streamRef.current = stream
      setCameraOpen(true)

      // Grab GPS at the same time
      setGpsLoading(true)
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setCapturedGPS({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
          })
          setCapturedTs(new Date().toISOString())
          setGpsLoading(false)
        },
        (err) => {
          setGpsError(`GPS unavailable: ${err.message}`)
          setGpsLoading(false)
        },
        { enableHighAccuracy: true, timeout: 15_000 }
      )
    } catch (error: unknown) {
      const errorName = error instanceof DOMException ? error.name : ''
      const message = errorName === 'NotAllowedError'
        ? 'Camera permission denied. Allow camera access in your browser settings, then try again.'
        : errorName === 'NotFoundError'
        ? 'No camera was found on this device.'
        : errorName === 'NotReadableError'
        ? 'The camera is already in use by another app. Close it and try again.'
        : error instanceof Error
        ? `Could not open the camera: ${error.message}`
        : 'Could not open the camera. Check your browser permissions and try again.'
      setCameraError(message)
      toast.error(message)
    }
  }, [])

  useEffect(() => {
    if (!cameraOpen) return

    const video = videoRef.current
    const stream = streamRef.current
    if (!video || !stream) return

    video.srcObject = stream
    void video.play().catch((error: unknown) => {
      if (streamRef.current !== stream) return
      const message = error instanceof Error
        ? `Camera preview could not start: ${error.message}`
        : 'Camera preview could not start. Close and reopen the camera.'
      setCameraError(message)
    })

    return () => {
      if (video.srcObject === stream) video.srcObject = null
    }
  }, [cameraOpen])

  const closeCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
    setCameraOpen(false)
    setCameraError(null)
  }, [])

  const capturePhoto = useCallback(() => {
    const video  = videoRef.current
    const canvas = canvasRef.current
    if (!video || !canvas) return

    canvas.width  = video.videoWidth
    canvas.height = video.videoHeight
    canvas.getContext('2d')?.drawImage(video, 0, 0)

    canvas.toBlob(
      (blob) => {
        if (!blob) return
        setCapturedBlob(blob)
        setCapturedPreview(canvas.toDataURL('image/jpeg'))
        setCapturedTs(new Date().toISOString())
        closeCamera()
      },
      'image/jpeg',
      0.9
    )
  }, [closeCamera])

  // ── Upload after-photo ─────────────────────────────────────────────────────

  const uploadResolution = async () => {
    if (!capturedBlob) {
      toast.error('Please capture an after-photo first')
      return
    }
    if (!capturedGPS) {
      toast.error('GPS location is required. Please wait for location lock.')
      return
    }

    setUploading(true)
    try {
      const form = new FormData()
      form.append('after_photo', capturedBlob, 'after.jpg')
      form.append('capture_lat', String(capturedGPS.lat))
      form.append('capture_lng', String(capturedGPS.lng))
      form.append('capture_accuracy', String(capturedGPS.accuracy))
      form.append('capture_timestamp', capturedTs || new Date().toISOString())
      if (note) form.append('resolution_note', note)

      await api.post(`/tickets/${ticketId}/resolve`, form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      toast.success('After-photo uploaded — AI verification in progress…')
      setCapturedBlob(null)
      setCapturedPreview(null)
      setCapturedGPS(null)
      onUpdated()
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Upload failed'))
    } finally {
      setUploading(false)
    }
  }

  // ── Citizen verification ───────────────────────────────────────────────────

  const citizenVerify = async (accepted: boolean) => {
    setVerifying(true)
    try {
      await api.post(`/tickets/${ticketId}/citizen-verify`, {
        accepted,
        reason: accepted ? undefined : rejectionReason || undefined,
      })
      toast.success(accepted ? 'Issue marked as resolved — ticket closed' : 'Ticket reopened')
      onUpdated()
    } catch {
      toast.error('Could not submit verification')
    } finally {
      setVerifying(false)
    }
  }

  // ── Render helpers ─────────────────────────────────────────────────────────

  const isOfficer = user?.role === 'officer' || user?.role === 'admin'

  const resolutionResult = aiVisionResult as VisionResult | null | undefined
  const confidencePct = resolutionResult?.confidence != null
    ? Math.round(resolutionResult.confidence * 100)
    : null

  // Distance check indicator
  const distanceNote = ticketLat && ticketLng && capturedGPS
    ? (() => {
        const R = 6371000
        const dLat = (capturedGPS.lat - ticketLat) * (Math.PI / 180)
        const dLng = (capturedGPS.lng - ticketLng) * (Math.PI / 180)
        const a = Math.sin(dLat / 2) ** 2 +
          Math.cos(ticketLat * Math.PI / 180) *
          Math.cos(capturedGPS.lat * Math.PI / 180) *
          Math.sin(dLng / 2) ** 2
        return Math.round(2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)))
      })()
    : null

  // ── RENDER ────────────────────────────────────────────────────────────────

  return (
    <div className="card border border-blue-200 space-y-4">
      {/* Title */}
      <div className="flex items-center gap-2">
        <div className="w-7 h-7 bg-blue-600 rounded-lg flex items-center justify-center">
          <Camera className="w-4 h-4 text-white" />
        </div>
        <h3 className="font-semibold text-gray-800">
          Resolution Verification <span className="text-xs text-gray-500">· {ticketNumber}</span>
        </h3>
        {resolutionVerified === true && (
          <span className="ml-auto text-xs bg-green-100 text-green-700 px-2 py-0.5 rounded-full">
            ✓ AI Verified
          </span>
        )}
        {resolutionVerified === false && resolutionResult && (
          <span className="ml-auto text-xs bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full">
            ⚠ Needs Review
          </span>
        )}
      </div>

      {/* ── AI vision result (shown after officer uploads after-photo) ───── */}
      {resolutionResult && (
        <div className={`rounded-xl p-4 border ${
          resolutionResult.issue_resolved
            ? 'bg-green-50 border-green-200'
            : 'bg-amber-50 border-amber-200'
        }`}>
          <div className="flex items-start gap-3 mb-3">
            {resolutionResult.issue_resolved ? (
              <CheckCircle2 className="w-5 h-5 text-green-600 flex-shrink-0 mt-0.5" />
            ) : (
              <XCircle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
            )}
            <div>
              <p className={`font-semibold ${resolutionResult.issue_resolved ? 'text-green-800' : 'text-amber-800'}`}>
                {resolutionResult.issue_resolved ? 'Issue Appears Resolved' : 'Resolution Unclear'}
              </p>
              {resolutionResult.explanation && (
                <p className="text-sm text-gray-600 mt-1">{resolutionResult.explanation}</p>
              )}
            </div>
          </div>

          {/* Confidence bar */}
          {confidencePct != null && (
            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs text-gray-500">AI Confidence</span>
                <span className="text-sm font-bold text-gray-800">{confidencePct}%</span>
              </div>
              <div className="h-2 bg-gray-200 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    confidencePct >= 75 ? 'bg-green-500' :
                    confidencePct >= 40 ? 'bg-amber-400' : 'bg-red-400'
                  }`}
                  style={{ width: `${confidencePct}%` }}
                />
              </div>
              {confidencePct < HIGH_CONFIDENCE * 100 && (
                <p className="text-xs text-amber-600 mt-1 flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3" />
                  Low confidence — manual review recommended
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── Officer upload panel (only for in-progress / assigned tickets) ── */}
      {isOfficer && ['In Progress', 'Assigned', 'Triaged', 'Reopened'].includes(ticketStatus) && (
        <div className="space-y-3">
          <p className="text-sm text-gray-600">
            Upload an after-photo to verify resolution. The photo must be taken
            on-site (within 50 m of the original complaint).
          </p>

          {/* Camera / preview */}
          {!capturedPreview && !cameraOpen && (
            <button
              onClick={openCamera}
              className="btn-secondary w-full flex items-center justify-center gap-2"
            >
              <Camera className="w-4 h-4" />
              Open Camera for After-Photo
            </button>
          )}

          {cameraError && !cameraOpen && (
            <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
              {cameraError}
            </p>
          )}

          {/* Live camera */}
          {cameraOpen && (
            <div className="relative rounded-xl overflow-hidden bg-black">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full max-h-56 object-cover"
              />
              {cameraError && (
                <p role="alert" className="absolute top-2 left-2 right-2 text-xs text-white bg-red-700/90 rounded-lg p-2">
                  {cameraError}
                </p>
              )}
              <div className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/70 p-3 flex items-center justify-between">
                {/* GPS indicator */}
                <div className="flex items-center gap-1 text-xs text-white">
                  <MapPin className={`w-3.5 h-3.5 ${gpsLoading ? 'animate-pulse text-yellow-400' : capturedGPS ? 'text-green-400' : 'text-red-400'}`} />
                  {gpsLoading ? 'Acquiring GPS…' : capturedGPS ? `±${capturedGPS.accuracy.toFixed(0)}m` : (gpsError || 'No GPS')}
                </div>
                {/* Capture button */}
                <button
                  onClick={capturePhoto}
                  className="w-12 h-12 bg-white rounded-full border-4 border-gray-200 hover:scale-105 transition-transform"
                  aria-label="Capture photo"
                />
                {/* Cancel */}
                <button onClick={closeCamera} className="text-xs text-white/70 hover:text-white">
                  Cancel
                </button>
              </div>
            </div>
          )}

          {/* Hidden canvas for capture */}
          <canvas ref={canvasRef} className="hidden" />

          {/* Preview + GPS status */}
          {capturedPreview && (
            <div className="space-y-2">
              <div className="relative rounded-xl overflow-hidden">
                <img src={capturedPreview} alt="After photo preview" className="w-full max-h-48 object-cover" />
                <button
                  onClick={() => { setCapturedPreview(null); setCapturedBlob(null) }}
                  className="absolute top-2 right-2 bg-black/60 text-white text-xs px-2 py-1 rounded-lg"
                >
                  Retake
                </button>
              </div>

              {/* GPS status */}
              {capturedGPS ? (
                <div className={`flex items-center gap-2 text-xs rounded-lg px-3 py-2 ${
                  distanceNote != null && distanceNote > 50
                    ? 'bg-red-50 text-red-700 border border-red-200'
                    : 'bg-green-50 text-green-700 border border-green-200'
                }`}>
                  <MapPin className="w-3.5 h-3.5" />
                  {distanceNote != null
                    ? `${distanceNote}m from original site (max 50m)`
                    : `${capturedGPS.lat.toFixed(5)}, ${capturedGPS.lng.toFixed(5)} ±${capturedGPS.accuracy.toFixed(0)}m`}
                </div>
              ) : (
                <div className="flex items-center gap-2 text-xs bg-amber-50 text-amber-700 border border-amber-200 rounded-lg px-3 py-2">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  {gpsError || 'Waiting for GPS…'}
                </div>
              )}
            </div>
          )}

          {/* Resolution note */}
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            placeholder="Resolution notes (optional)…"
            className="input resize-none"
          />

          {capturedPreview && (
            <button
              onClick={uploadResolution}
              disabled={uploading || !capturedGPS}
              className="btn-primary w-full"
            >
              {uploading ? (
                <><Loader2 className="w-4 h-4 animate-spin mr-1.5" />Uploading &amp; Verifying…</>
              ) : (
                <><Upload className="w-4 h-4 mr-1.5" />Submit After-Photo</>
              )}
            </button>
          )}
        </div>
      )}

      {/* ── Citizen verification prompt (shown when ticket is Resolved) ──── */}
      {ticketStatus === 'Resolved' && citizenVerified == null && (
        <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 space-y-3">
          <div className="flex items-start gap-2">
            <Info className="w-4 h-4 text-blue-600 flex-shrink-0 mt-0.5" />
            <p className="text-sm text-blue-800">
              The issue has been marked as resolved by the field officer.
              Does this resolution satisfy your complaint?
            </p>
          </div>

          <textarea
            value={rejectionReason}
            onChange={(e) => setRejectionReason(e.target.value)}
            rows={2}
            placeholder="If rejecting: describe what is still unresolved…"
            className="input resize-none text-sm"
          />

          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => citizenVerify(false)}
              disabled={verifying}
              className="btn-secondary text-red-600 hover:border-red-300"
            >
              {verifying ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : '✗ Reject'}
            </button>
            <button
              onClick={() => citizenVerify(true)}
              disabled={verifying}
              className="btn-primary"
            >
              {verifying ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : '✓ Confirm Resolved'}
            </button>
          </div>
        </div>
      )}

      {/* ── Citizen has already verified ──────────────────────────────────── */}
      {citizenVerified === true && (
        <div className="flex items-center gap-2 bg-green-50 border border-green-200 rounded-xl px-4 py-3">
          <CheckCircle2 className="w-4 h-4 text-green-600" />
          <p className="text-sm text-green-800">Citizen confirmed resolution — ticket closed.</p>
        </div>
      )}
      {citizenVerified === false && (
        <div className="flex items-center gap-2 bg-red-50 border border-red-200 rounded-xl px-4 py-3">
          <XCircle className="w-4 h-4 text-red-600" />
          <p className="text-sm text-red-800">Citizen rejected resolution — ticket reopened.</p>
        </div>
      )}
    </div>
  )
}
