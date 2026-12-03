"""
WebSocket connection manager for real-time ticket status updates.

Rooms:
  - ticket:<ticket_id>  → citizen tracking page
  - admin               → admin dashboard
  - officer:<user_id>   → officer's assigned queue

Usage:
    await ws_manager.broadcast_ticket(ticket_id, event_data)
    await ws_manager.broadcast_admin(event_data)
"""
import json
import logging
from typing import Dict, Set
from fastapi import WebSocket

logger = logging.getLogger(__name__)


class ConnectionManager:
    def __init__(self):
        # Maps room_key → set of WebSocket connections
        self._rooms: Dict[str, Set[WebSocket]] = {}

    def _get_room(self, key: str) -> Set[WebSocket]:
        if key not in self._rooms:
            self._rooms[key] = set()
        return self._rooms[key]

    async def connect(self, websocket: WebSocket, room: str):
        await websocket.accept()
        self._get_room(room).add(websocket)
        logger.info(f"WS connected: room={room} total={len(self._rooms[room])}")

    def disconnect(self, websocket: WebSocket, room: str):
        self._get_room(room).discard(websocket)
        logger.info(f"WS disconnected: room={room} remaining={len(self._rooms.get(room, set()))}")

    async def _send_to_room(self, room: str, data: dict):
        """Broadcast JSON to all connections in a room; remove stale ones."""
        message = json.dumps(data)
        dead: Set[WebSocket] = set()
        for ws in list(self._get_room(room)):
            try:
                await ws.send_text(message)
            except Exception:
                dead.add(ws)
        for ws in dead:
            self._rooms[room].discard(ws)

    async def broadcast_ticket(self, ticket_id: int, event: dict):
        """Push an event to everyone watching a specific ticket."""
        await self._send_to_room(f"ticket:{ticket_id}", event)
        # Also push to admin room
        await self._send_to_room("admin", {**event, "_room": f"ticket:{ticket_id}"})

    async def broadcast_admin(self, event: dict):
        """Push to the admin dashboard room."""
        await self._send_to_room("admin", event)

    async def broadcast_officer(self, officer_id: int, event: dict):
        """Push to a specific officer's room."""
        await self._send_to_room(f"officer:{officer_id}", event)

    def room_count(self, room: str) -> int:
        return len(self._rooms.get(room, set()))


# Singleton instance imported by all routes
ws_manager = ConnectionManager()
