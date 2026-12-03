/**
 * GeoPhotoCapture — the core geo-tagged photo capture component.
 *
 * Implements the spec:
 *   - In-app camera ONLY via getUserMedia (no gallery unless EXIF GPS is present and recent)
 *   - GPS captured at moment of shutter press (highest accuracy)
 *   - Live GPS overlay on viewfinder (accuracy level coloured)
 *   - Countdown shutter animation
 *   - Preview shows watermark overlay simulation
 *   - GPS spoof warning if accuracy > threshold
 */
import { useState, useRef, useEffect, useCallback } from 'react'
import { Camera, X, MapPin, AlertTriangle, CheckCircle2, Loader2, ImageIcon } from 'lucide-react'
import {
  useGeolocation,
  gpsAccuracyLevel,
  GPS_ACCURACY_COLORS,
  GPS_ACCURACY_ICONS,
  type GpsState,
} from '@/hooks/useGeolocation'
import { cn } from '@/utils/format'

interface Props {
  onCapture: (file: File, gps: GpsState | null) => void
  onClear: () => void
  previewUrl: string | null
  gpsData: GpsState | null
  disabled?: boolean
}

export default function GeoPhotoCapture({
  onCapture,
  onClear,
  previewUrl,
  gpsData,
  disabled = false,
}: Props) {
  const [mode, setMode] = useState<'idle' | 'camera' | 'gallery-warning'>('idle')
  const [countdown, setCountdown] = useState<number | null>(null)
  const [streamError, setStreamError] = useState<string | null>(null)
  const [galleryFile, setGalleryFile] = useState<File | null>(null)

  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const { gps, loading: gpsLoading, error: gpsError, capture: captureGps } = useGeolocation()

  // Sync parent GPS after capture
  const currentGps = gpsData ?? gps

  // ── Open in-app camera ──────────────────────────────────────────────────────
  const openCamera = async () => {
    setStreamError(null)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920, min: 640 },
          height: { ideal: 1440, min: 480 },
        },
      })
      streamRef.current = stream
      setMode('camera')
      // Capture GPS immediately when camera opens
      captureGps()
      // Attach stream to video element after mount
      requestAnimationFrame(() => {
        if (videoRef.current) videoRef.current.srcObject = stream
      })
    } catch (error: unknown) {
      const errorName = error instanceof DOMException ? error.name : ''
      const errorMessage = error instanceof Error ? error.message : 'Unknown error'
      const msg =
        errorName === 'NotAllowedError'
          ? 'Camera permission denied. Please allow camera access in browser settings.'
          : errorName === 'NotFoundError'
          ? 'No camera found on this device.'
          : `Camera error: ${errorMessage}`
      setStreamError(msg)
    }
  }

  const closeCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    setMode('idle')
    setCountdown(null)
  }, [])

  // Cleanup on unmount
  useEffect(() => () => closeCamera(), [closeCamera])

  // ── Shutter with countdown ──────────────────────────────────────────────────
  const triggerShutter = () => {
    // Re-capture GPS right at shutter press for best accuracy
    captureGps()
    setCountdown(3)
  }

  useEffect(() => {
    if (countdown === null) return
    if (countdown > 0) {
      const t = setTimeout(() => setCountdown((c) => (c ?? 1) - 1), 1000)
      return () => clearTimeout(t)
    }
    // Countdown finished — capture
    doCapture()
  }, [countdown])

  const doCapture = () => {
    const video = videoRef.current
    if (!video) return
    setCountdown(null)

    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth || 1280
    canvas.height = video.videoHeight || 960
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.drawImage(video, 0, 0)

    canvas.toBlob(
      (blob) => {
        if (!blob) return
        const file = new File([blob], `grievance-${Date.now()}.jpg`, { type: 'image/jpeg' })
        closeCamera()
        onCapture(file, gps)
      },
      'image/jpeg',
      0.92,
    )
  }

  // ── Gallery upload (fallback — EXIF required) ───────────────────────────────
  const handleGallerySelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setGalleryFile(file)
    setMode('gallery-warning')
  }

  const confirmGalleryUpload = () => {
    // Backend will verify EXIF GPS; we pass null GPS (backend extracts from EXIF)
    if (galleryFile) {
      onCapture(galleryFile, null)
      setMode('idle')
      setGalleryFile(null)
    }
  }

  // ── GPS status badge ────────────────────────────────────────────────────────
  const GpsBadge = ({ compact = false }: { compact?: boolean }) => {
    if (!currentGps && !gpsLoading) return null
    if (gpsLoading) {
      return (
        <div className="flex items-center gap-1.5 text-xs text-blue-600 bg-blue-50 px-2 py-1 rounded-full border border-blue-200">
          <Loader2 className="w-3 h-3 animate-spin" />
          {!compact && 'Acquiring GPS…'}
        </div>
      )
    }
    if (!currentGps) return null
    const level = gpsAccuracyLevel(currentGps.accuracy)
    const colorCls = GPS_ACCURACY_COLORS[level]
    return (
      <div className={cn('flex items-center gap-1 text-xs px-2 py-1 rounded-full border', colorCls)}>
        <span>{GPS_ACCURACY_ICONS[level]}</span>
        <span>±{currentGps.accuracy.toFixed(0)}m</span>
        {!compact && (
          <span className="font-medium capitalize ml-0.5">{level}</span>
        )}
      </div>
    )
  }

  // ── Render: camera overlay ─────────────────────────────────────────────────
  if (mode === 'camera') {
    return (
      <div className="fixed inset-0 z-50 bg-black flex flex-col">
        {/* Top bar */}
        <div className="flex justify-between items-center px-4 py-3 bg-black/50">
          <span className="text-white font-semibold text-sm">📷 Geo-Tagged Photo</span>
          <button onClick={closeCamera} className="text-white p-1">
            <X className="w-6 h-6" />
          </button>
        </div>

        {/* Viewfinder */}
        <div className="flex-1 relative overflow-hidden">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="w-full h-full object-cover"
          />

          {/* Grid overlay (rule-of-thirds) */}
          <div className="absolute inset-0 pointer-events-none">
            <div className="w-full h-full grid grid-cols-3 grid-rows-3">
              {Array(9).fill(0).map((_, i) => (
                <div key={i} className="border border-white/20" />
              ))}
            </div>
          </div>

          {/* GPS status overlay */}
          <div className="absolute top-3 left-3 flex flex-col gap-1.5">
            <GpsBadge />
            {currentGps && gpsAccuracyLevel(currentGps.accuracy) === 'unusable' && (
              <div className="bg-red-500/80 text-white text-xs px-2 py-1 rounded-full flex items-center gap-1">
                <AlertTriangle className="w-3 h-3" />
                Poor GPS — move to open area
              </div>
            )}
          </div>

          {/* GPS coordinates overlay */}
          {currentGps && (
            <div className="absolute bottom-20 left-3 right-3 bg-black/60 text-white text-xs px-3 py-1.5 rounded-lg">
              <div className="flex items-center justify-between">
                <span>📍 {currentGps.lat.toFixed(5)}, {currentGps.lng.toFixed(5)}</span>
                <span className="text-gray-300">{currentGps.timestamp.toLocaleTimeString()}</span>
              </div>
            </div>
          )}

          {/* Countdown overlay */}
          {countdown !== null && countdown > 0 && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/40">
              <div className="text-white text-8xl font-bold drop-shadow-lg animate-ping">
                {countdown}
              </div>
            </div>
          )}
        </div>

        {/* Shutter bar */}
        <div className="bg-black px-6 py-5 flex items-center justify-between">
          {/* Gallery fallback */}
          <button
            onClick={() => fileInputRef.current?.click()}
            className="text-white/70 text-xs flex flex-col items-center gap-1"
          >
            <ImageIcon className="w-6 h-6" />
            <span>Gallery*</span>
          </button>

          {/* Main shutter */}
          <button
            onClick={triggerShutter}
            disabled={countdown !== null}
            className={cn(
              'w-18 h-18 rounded-full border-4 border-white transition-all',
              countdown !== null
                ? 'bg-red-500 scale-90 border-red-300'
                : 'bg-white hover:bg-gray-100 active:scale-95'
            )}
            style={{ width: 72, height: 72 }}
          />

          {/* Re-capture GPS */}
          <button
            onClick={captureGps}
            disabled={gpsLoading}
            className="text-white/70 text-xs flex flex-col items-center gap-1"
          >
            {gpsLoading
              ? <Loader2 className="w-6 h-6 animate-spin" />
              : <MapPin className="w-6 h-6" />}
            <span>Refresh GPS</span>
          </button>
        </div>

        <p className="text-white/40 text-center text-xs pb-2">
          *Gallery uploads require EXIF GPS metadata and will be verified
        </p>
      </div>
    )
  }

  // ── Render: gallery-warning confirmation ───────────────────────────────────
  if (mode === 'gallery-warning') {
    return (
      <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-2xl">
          <div className="flex items-center gap-3 mb-4">
            <AlertTriangle className="w-8 h-8 text-orange-500 flex-shrink-0" />
            <div>
              <h3 className="font-semibold text-gray-900">Gallery Upload Notice</h3>
              <p className="text-xs text-gray-500">Verification required</p>
            </div>
          </div>
          <p className="text-sm text-gray-700 mb-4">
            Gallery images are accepted <strong>only if</strong> they contain EXIF GPS data
            captured within the last 5 minutes. The backend will verify this automatically.
          </p>
          <p className="text-xs text-orange-600 bg-orange-50 rounded-lg p-2 mb-4">
            ⚠️ Images without valid GPS EXIF will be rejected. Use the in-app camera for
            best results.
          </p>
          <div className="flex gap-2">
            <button
              onClick={() => { setMode('idle'); setGalleryFile(null) }}
              className="btn-secondary flex-1 text-sm"
            >
              Cancel
            </button>
            <button
              onClick={confirmGalleryUpload}
              className="btn-primary flex-1 text-sm"
            >
              Upload Anyway
            </button>
          </div>
        </div>
      </div>
    )
  }

  // ── Render: idle / preview ──────────────────────────────────────────────────
  return (
    <div>
      {/* Hidden gallery input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={handleGallerySelect}
      />

      {previewUrl ? (
        // Photo preview
        <div className="relative rounded-xl overflow-hidden">
          <img src={previewUrl} alt="Captured photo" className="w-full max-h-56 object-cover" />

          {/* Simulated watermark overlay */}
          {currentGps && (
            <div className="absolute bottom-0 left-0 right-0 bg-black/70 text-white text-xs px-3 py-2 space-y-0.5">
              <div>📍 Lat: {currentGps.lat.toFixed(6)}, Lng: {currentGps.lng.toFixed(6)}</div>
              <div>🕐 {currentGps.timestamp.toLocaleString()}</div>
            </div>
          )}

          {/* Accuracy badge */}
          <div className="absolute top-2 left-2">
            <GpsBadge />
          </div>

          {/* Remove button */}
          <button
            type="button"
            onClick={onClear}
            className="absolute top-2 right-2 bg-red-500 text-white rounded-full w-7 h-7 flex items-center justify-center shadow-lg"
          >
            <X className="w-4 h-4" />
          </button>

          {/* GPS warning if unusable */}
          {currentGps && gpsAccuracyLevel(currentGps.accuracy) === 'unusable' && (
            <div className="absolute top-10 left-2 right-2 bg-red-500/90 text-white text-xs rounded-lg px-2 py-1 flex items-center gap-1">
              <AlertTriangle className="w-3 h-3 flex-shrink-0" />
              GPS accuracy {currentGps.accuracy.toFixed(0)}m exceeds 50m limit — submission may be rejected
            </div>
          )}

          {/* Retake button */}
          <button
            type="button"
            onClick={openCamera}
            disabled={disabled}
            className="absolute bottom-10 right-2 bg-black/60 text-white text-xs px-3 py-1.5 rounded-full"
          >
            Retake
          </button>
        </div>
      ) : (
        // No photo yet
        <div className="grid grid-cols-2 gap-3">
          {/* Camera button */}
          <button
            type="button"
            onClick={openCamera}
            disabled={disabled}
            className="flex flex-col items-center gap-2 p-5 border-2 border-dashed border-gray-300 rounded-xl hover:border-primary-400 hover:bg-primary-50 transition-colors disabled:opacity-50 group"
          >
            <Camera className="w-9 h-9 text-gray-400 group-hover:text-primary-500 transition-colors" />
            <span className="text-sm text-gray-600 font-medium">In-App Camera</span>
            <span className="text-xs text-gray-400 text-center leading-tight">GPS + photo in one tap</span>
          </button>

          {/* GPS standalone button */}
          <button
            type="button"
            onClick={() => captureGps()}
            disabled={gpsLoading || disabled}
            className="flex flex-col items-center gap-2 p-5 border-2 border-dashed border-gray-300 rounded-xl hover:border-primary-400 hover:bg-primary-50 transition-colors disabled:opacity-50 group"
          >
            {gpsLoading
              ? <Loader2 className="w-9 h-9 text-primary-500 animate-spin" />
              : currentGps
              ? <CheckCircle2 className="w-9 h-9 text-green-500" />
              : <MapPin className="w-9 h-9 text-gray-400 group-hover:text-primary-500 transition-colors" />}
            <span className="text-sm text-gray-600 font-medium">
              {currentGps ? 'GPS Captured' : 'Get Location'}
            </span>
            {currentGps ? (
              <GpsBadge compact />
            ) : (
              <span className="text-xs text-gray-400">Required for submission</span>
            )}
          </button>
        </div>
      )}

      {/* Stream error */}
      {streamError && (
        <div className="mt-2 flex items-start gap-2 text-sm text-red-600 bg-red-50 p-3 rounded-lg border border-red-200">
          <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
          {streamError}
        </div>
      )}

      {/* GPS error */}
      {gpsError && (
        <div className="mt-2 flex items-start gap-2 text-sm text-orange-600 bg-orange-50 p-3 rounded-lg border border-orange-200">
          <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
          {gpsError}
        </div>
      )}
    </div>
  )
}
