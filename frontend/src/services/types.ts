/** Shared TypeScript types matching backend Pydantic schemas */

export type UserRole = 'citizen' | 'officer' | 'admin'
export type TicketStatus =
  | 'Submitted' | 'Triaged' | 'Assigned' | 'In Progress'
  | 'Resolved' | 'Verified' | 'Closed' | 'Reopened'
export type Priority = 'Critical' | 'High' | 'Medium' | 'Low'
export type MediaType = 'before_photo' | 'after_photo' | 'document'

export interface Department {
  id: number
  name: string
  code: string
  sla_hours: number
  email?: string
  is_active: boolean
}

export interface Ticket {
  id: number
  ticket_number: string
  title: string
  description: string
  category?: string
  status: TicketStatus
  priority?: Priority
  urgency_score?: number
  address?: string
  ward?: string
  latitude?: number
  longitude?: number
  department?: Department
  ai_sentiment?: string
  ai_reasoning?: string
  ai_override: boolean
  affected_citizens_count: number
  sla_deadline?: string
  sla_breached: boolean
  resolution_note?: string
  resolution_verified?: boolean
  resolution_confidence?: number
  citizen_verified?: boolean | null
  parent_ticket_id?: number
  parent_ticket_number?: string
  created_at: string
  updated_at: string
  resolved_at?: string
}

export interface TicketEvent {
  id: number
  ticket_id: number
  actor_name?: string
  actor_role?: string
  action: string
  old_value?: string
  new_value?: string
  metadata_?: Record<string, unknown>
  ip_address?: string
  event_hash?: string
  prev_hash?: string
  created_at: string
}

export interface TicketMedia {
  id: number
  ticket_id: number
  media_type: MediaType
  file_path: string
  capture_lat?: number
  capture_lng?: number
  capture_timestamp?: string
  gps_verified: boolean
  gps_spoof_flagged: boolean
  vision_result?: unknown
  created_at: string
}

export interface DashboardKPI {
  total_open: number
  total_resolved: number
  total_sla_breached: number
  avg_resolution_hours?: number
  critical_open: number
  todays_submissions: number
}

export interface CategoryStat {
  category: string
  count: number
}

export interface DepartmentPerf {
  department: string
  total: number
  resolved: number
  avg_hours?: number
  sla_breach_rate: number
}

export interface ResolutionTrendPoint {
  date: string
  submitted: number
  resolved: number
}

export interface HotspotPrediction {
  id: number
  ward?: string
  h3_cell?: string
  category?: string
  complaint_count: number
  predicted_volume?: number
  risk_score?: number
  reason?: string
  center_lat?: number
  center_lng?: number
  radius_km?: number
  generated_at: string
}

export interface GeoJSONFeature {
  type: 'Feature'
  geometry: { type: 'Point'; coordinates: [number, number] }
  properties: {
    id: number
    ticket_number: string
    status?: string
    priority?: string
    category?: string
    title: string
    urgency_score?: number
    ward?: string
  }
}

export interface GeoJSON {
  type: 'FeatureCollection'
  features: GeoJSONFeature[]
}
