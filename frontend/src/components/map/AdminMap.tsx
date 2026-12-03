/**
 * Leaflet map for admin — clustered markers + heatmap layer toggle.
 */
import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type {
  DivIcon,
  LayerGroup,
  Map as LeafletMap,
  MarkerClusterGroup,
  MarkerClusterGroupOptions,
} from 'leaflet'
import api from '@/services/api'
import type { GeoJSON, HotspotPrediction } from '@/services/types'
import { priorityColor } from '@/utils/format'

// Dynamically loaded to avoid SSR issues
type LeafletNamespace = typeof import('leaflet') & {
  markerClusterGroup?: (options?: MarkerClusterGroupOptions) => MarkerClusterGroup
}
type LeafletWindow = Window & { L?: LeafletNamespace }
interface MarkerClusterPluginExports {
  MarkerClusterGroup?: new (options?: MarkerClusterGroupOptions) => MarkerClusterGroup
  default?: {
    MarkerClusterGroup?: new (options?: MarkerClusterGroupOptions) => MarkerClusterGroup
  }
}
let L: LeafletNamespace | null = null

async function loadLeaflet() {
  if (L) return
  const leaflet = Object.assign({}, await import('leaflet')) as LeafletNamespace
  ;(window as LeafletWindow).L = leaflet
  const markerClusterPlugin = await import('leaflet.markercluster') as MarkerClusterPluginExports
  const MarkerClusterGroupClass =
    markerClusterPlugin.MarkerClusterGroup ?? markerClusterPlugin.default?.MarkerClusterGroup
  if (!MarkerClusterGroupClass) {
    throw new Error('Leaflet marker clustering failed to initialize')
  }
  leaflet.markerClusterGroup = (options) => new MarkerClusterGroupClass(options)
  L = leaflet
  // Fix default icon paths
  delete (leaflet.Icon.Default.prototype as { _getIconUrl?: unknown })._getIconUrl
  leaflet.Icon.Default.mergeOptions({
    iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
    iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
    shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
  })
}

function priorityIcon(leaflet: LeafletNamespace, priority?: string): DivIcon {
  const color = priorityColor(priority)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 36" width="24" height="36">
    <path d="M12 0C5.37 0 0 5.37 0 12c0 9 12 24 12 24s12-15 12-24C24 5.37 18.63 0 12 0z" fill="${color}"/>
    <circle cx="12" cy="12" r="6" fill="white"/>
  </svg>`
  return leaflet.divIcon({
    html: svg,
    className: '',
    iconSize: [24, 36],
    iconAnchor: [12, 36],
    popupAnchor: [0, -36],
  })
}

export default function AdminMap() {
  const mapRef = useRef<HTMLDivElement>(null)
  const mapInstanceRef = useRef<LeafletMap | null>(null)
  const clusterRef = useRef<MarkerClusterGroup | null>(null)
  const hotspotLayerRef = useRef<LayerGroup | null>(null)
  const [mapReady, setMapReady] = useState(false)

  const { data: geoData } = useQuery<GeoJSON>({
    queryKey: ['mapData'],
    queryFn: () => api.get('/dashboard/map-data').then((r) => r.data),
    refetchInterval: 60_000,
  })

  const { data: hotspots = [] } = useQuery<HotspotPrediction[]>({
    queryKey: ['hotspots'],
    queryFn: () => api.get('/dashboard/hotspots').then((r) => r.data),
  })

  // Init map
  useEffect(() => {
    loadLeaflet().then(() => {
      const leaflet = L
      if (!mapRef.current || mapInstanceRef.current || !leaflet) return
      const map = leaflet.map(mapRef.current, {
        center: [12.9716, 77.5946], // Bangalore
        zoom: 12,
      })
      leaflet.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap contributors',
      }).addTo(map)
      mapInstanceRef.current = map
      setMapReady(true)
    }).catch((error: unknown) => {
      console.error('Could not initialize the admin map:', error)
    })
    return () => {
      mapInstanceRef.current?.remove()
      mapInstanceRef.current = null
      setMapReady(false)
    }
  }, [])

  // Update markers when data changes
  useEffect(() => {
    const leaflet = L
    const map = mapInstanceRef.current
    if (!mapReady || !map || !geoData || !leaflet) return
    if (clusterRef.current) {
      map.removeLayer(clusterRef.current)
    }
    const cluster = leaflet.markerClusterGroup({ chunkedLoading: true })
    geoData.features.forEach((f) => {
      const [lng, lat] = f.geometry.coordinates
      const { title, ticket_number, priority, status, category } = f.properties
      const marker = leaflet.marker([lat, lng], { icon: priorityIcon(leaflet, priority) })
      marker.bindPopup(`
        <div style="min-width:180px">
          <p style="font-size:11px;color:#888;margin:0">${ticket_number}</p>
          <p style="font-weight:600;margin:4px 0">${title}</p>
          <p style="font-size:12px;margin:0">${category ?? ''} · <strong>${priority ?? '—'}</strong></p>
          <p style="font-size:12px;color:#555;margin:2px 0">${status}</p>
          <a href="/officer/ticket/${f.properties.id}" style="font-size:12px;color:#2563eb">View ticket →</a>
        </div>
      `)
      cluster.addLayer(marker)
    })
    map.addLayer(cluster)
    clusterRef.current = cluster

    // Hotspot circles
    if (hotspotLayerRef.current) {
      map.removeLayer(hotspotLayerRef.current)
    }
    const hotspotLayer = leaflet.layerGroup()
    hotspots.forEach((h) => {
      if (!h.center_lat || !h.center_lng) return
      leaflet.circle([h.center_lat, h.center_lng], {
        radius: (h.radius_km || 0.5) * 1000,
        color: '#f97316',
        fillColor: '#fed7aa',
        fillOpacity: 0.3,
        weight: 2,
      })
        .bindPopup(`<strong>🔥 Hotspot</strong><br/>${h.category} · ${h.complaint_count} complaints<br/>${h.reason || ''}`)
        .addTo(hotspotLayer)
    })
    hotspotLayer.addTo(map)
    hotspotLayerRef.current = hotspotLayer
  }, [geoData, hotspots, mapReady])

  return <div ref={mapRef} style={{ height: '100%', width: '100%' }} />
}
