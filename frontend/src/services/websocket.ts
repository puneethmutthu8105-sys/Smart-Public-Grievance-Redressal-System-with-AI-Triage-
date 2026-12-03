/**
 * WebSocket client with auto-reconnect and event emitter.
 *
 * Usage:
 *   wsClient.connect()          — connect once (called in App.tsx after auth)
 *   wsClient.subscribeTicket(id) — join a ticket room
 *   wsClient.on('status_changed', handler)
 *   wsClient.off('status_changed', handler)
 *
 * Low-level helper (kept for backwards compat):
 *   connectWebSocket(path, onMessage, onClose)
 */

// ── Types ─────────────────────────────────────────────────────────────────────

export type WSMessage = {
  type: string
  [key: string]: unknown
}

type Handler = (msg: WSMessage) => void

// ── Low-level factory (kept for direct usage in existing components) ──────────

export function connectWebSocket(
  path: string,
  onMessage: (msg: WSMessage) => void,
  onClose?: () => void,
): WebSocket {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  const host     = window.location.host
  const url      = `${protocol}//${host}${path}`
  const ws       = new WebSocket(url)

  ws.onopen    = () => console.log(`WS connected: ${path}`)
  ws.onmessage = (event) => {
    try {
      const msg: WSMessage = JSON.parse(event.data)
      onMessage(msg)
    } catch {
      // non-JSON (pong, etc.)
    }
  }
  ws.onclose = () => { console.log(`WS closed: ${path}`); onClose?.() }
  ws.onerror = (err) => console.error(`WS error on ${path}:`, err)

  // Heartbeat — keep connection alive through idle timeouts
  const ping = setInterval(() => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send('ping')
    } else {
      clearInterval(ping)
    }
  }, 25_000)

  return ws
}

// ── Singleton client ──────────────────────────────────────────────────────────

class WebSocketClient {
  private ws: WebSocket | null = null
  private listeners = new Map<string, Set<Handler>>()
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private reconnectDelay = 2_000
  private maxDelay = 30_000
  private path = ''
  private subscribedTickets = new Set<number>()
  private isAdmin = false
  private userId: number | null = null
  private pingInterval: ReturnType<typeof setInterval> | null = null

  /** Connect to the admin or officer WebSocket room. */
  connect(userId: number, role: string) {
    this.userId   = userId
    this.isAdmin  = role === 'admin'
    this.path     = role === 'admin'
      ? '/ws/admin'
      : `/ws/officer/${userId}`
    this._open()
  }

  /** Connect to the public admin feed (no auth). */
  connectAdmin() {
    this.path = '/ws/admin'
    this._open()
  }

  disconnect() {
    this._clearTimers()
    this.ws?.close()
    this.ws = null
  }

  /** Subscribe to live updates for a specific ticket. */
  subscribeTicket(ticketId: number) {
    this.subscribedTickets.add(ticketId)
    this._send({ action: 'subscribe_ticket', ticket_id: ticketId })
  }

  unsubscribeTicket(ticketId: number) {
    this.subscribedTickets.delete(ticketId)
    this._send({ action: 'unsubscribe_ticket', ticket_id: ticketId })
  }

  on(eventType: string, handler: Handler) {
    if (!this.listeners.has(eventType)) {
      this.listeners.set(eventType, new Set())
    }
    this.listeners.get(eventType)!.add(handler)
  }

  off(eventType: string, handler: Handler) {
    this.listeners.get(eventType)?.delete(handler)
  }

  // ── Internal ──────────────────────────────────────────────────────────────

  private _open() {
    if (this.ws && this.ws.readyState < 2) return // already open/connecting

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const host     = window.location.host
    const url      = `${protocol}//${host}${this.path}`

    this.ws = new WebSocket(url)

    this.ws.onopen = () => {
      console.log('[WS] Connected:', this.path)
      this.reconnectDelay = 2_000
      // Re-subscribe to all watched tickets after reconnect
      this.subscribedTickets.forEach((id) => {
        this._send({ action: 'subscribe_ticket', ticket_id: id })
      })
      // Start heartbeat
      this.pingInterval = setInterval(() => {
        if (this.ws?.readyState === WebSocket.OPEN) {
          this.ws.send('ping')
        }
      }, 25_000)
    }

    this.ws.onmessage = (event) => {
      try {
        const msg: WSMessage = JSON.parse(event.data)
        this._emit(msg)
      } catch {
        // pong or malformed — ignore
      }
    }

    this.ws.onclose = () => {
      console.log('[WS] Closed, reconnecting in', this.reconnectDelay, 'ms')
      this._clearTimers()
      // Exponential backoff
      this.reconnectTimer = setTimeout(() => {
        this.reconnectDelay = Math.min(this.reconnectDelay * 2, this.maxDelay)
        this._open()
      }, this.reconnectDelay)
    }

    this.ws.onerror = (err) => {
      console.error('[WS] Error:', err)
    }
  }

  private _send(payload: Record<string, unknown>) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload))
    }
  }

  private _emit(msg: WSMessage) {
    // Emit to specific type listeners
    this.listeners.get(msg.type)?.forEach((h) => h(msg))
    // Also emit to '*' wildcard listeners (useful for TicketDetailPage)
    this.listeners.get('ticket_update')?.forEach((h) => h(msg))
  }

  private _clearTimers() {
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null }
    if (this.pingInterval)   { clearInterval(this.pingInterval);  this.pingInterval   = null }
  }
}

/** Global singleton instance */
export const wsClient = new WebSocketClient()
