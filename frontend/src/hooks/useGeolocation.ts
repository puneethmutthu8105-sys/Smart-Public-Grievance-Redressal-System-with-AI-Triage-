/**
 * useGeolocation — reusable high-accuracy GPS hook.
 * Returns live GPS state with accuracy color coding.
 */
import { useState, useCallback, useRef } from 'react'

export interface GpsState {
  lat: number
  lng: number
  accuracy: number
  altitude: number | null
  timestamp: Date
  source: 'gps' | 'network' | 'unknown'
}

export type GpsAccuracyLevel = 'excellent' | 'good' | 'poor' | 'unusable'

export function gpsAccuracyLevel(accuracy: number): GpsAccuracyLevel {
  if (accuracy <= 10) return 'excellent'
  if (accuracy <= 25) return 'good'
  if (accuracy <= 50) return 'poor'
  return 'unusable'
}

export const GPS_ACCURACY_COLORS: Record<GpsAccuracyLevel, string> = {
  excellent: 'text-green-600 bg-green-50 border-green-200',
  good:      'text-lime-600 bg-lime-50 border-lime-200',
  poor:      'text-yellow-600 bg-yellow-50 border-yellow-200',
  unusable:  'text-red-600 bg-red-50 border-red-200',
}

export const GPS_ACCURACY_ICONS: Record<GpsAccuracyLevel, string> = {
  excellent: '📍',
  good:      '🗺️',
  poor:      '⚠️',
  unusable:  '❌',
}

interface UseGeolocationOptions {
  /** If true, starts watching; if false, single-shot. Default: false */
  watch?: boolean
}

interface UseGeolocationReturn {
  gps: GpsState | null
  loading: boolean
  error: string | null
  capture: () => void
  reset: () => void
  accuracyLevel: GpsAccuracyLevel | null
}

export function useGeolocation(options: UseGeolocationOptions = {}): UseGeolocationReturn {
  const [gps, setGps] = useState<GpsState | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const watchIdRef = useRef<number | null>(null)

  const capture = useCallback(() => {
    if (!navigator.geolocation) {
      setError('Geolocation is not supported by this browser')
      return
    }
    setLoading(true)
    setError(null)

    const onSuccess = (pos: GeolocationPosition) => {
      setGps({
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
        altitude: pos.coords.altitude,
        timestamp: new Date(pos.timestamp),
        source: pos.coords.accuracy <= 20 ? 'gps' : 'network',
      })
      setLoading(false)
    }

    const onError = (err: GeolocationPositionError) => {
      const messages: Record<number, string> = {
        1: 'Location permission denied. Please enable in browser settings.',
        2: 'Location unavailable. Try moving to an open area.',
        3: 'Location request timed out. Please try again.',
      }
      setError(messages[err.code] || err.message)
      setLoading(false)
    }

    const opts: PositionOptions = {
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 0,
    }

    if (options.watch) {
      watchIdRef.current = navigator.geolocation.watchPosition(onSuccess, onError, opts)
    } else {
      navigator.geolocation.getCurrentPosition(onSuccess, onError, opts)
    }
  }, [options.watch])

  const reset = useCallback(() => {
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current)
      watchIdRef.current = null
    }
    setGps(null)
    setError(null)
  }, [])

  const accuracyLevel = gps ? gpsAccuracyLevel(gps.accuracy) : null

  return { gps, loading, error, capture, reset, accuracyLevel }
}
