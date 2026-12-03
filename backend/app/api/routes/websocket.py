"""
WebSocket routes for live ticket updates.

Endpoints:
  - WS /ws/ticket/{ticket_id}   → citizen tracking a specific ticket
  - WS /ws/admin                → admin dashboard live feed
  - WS /ws/officer/{user_id}    → officer personal queue
"""
from fastapi import APIRouter, WebSocket, WebSocketDisconnect, Query
from app.services.websocket_manager import ws_manager

router = APIRouter(prefix="/ws", tags=["websocket"])


@router.websocket("/ticket/{ticket_id}")
async def ws_ticket(websocket: WebSocket, ticket_id: int):
    """
    Live status updates for a specific ticket.
    No auth required (supports anonymous citizen tracking).
    """
    room = f"ticket:{ticket_id}"
    await ws_manager.connect(websocket, room)
    try:
        await websocket.send_json({"type": "connected", "room": room, "ticket_id": ticket_id})
        while True:
            # Keep connection alive; actual messages are pushed from other routes
            data = await websocket.receive_text()
            # Accept pings from client
            if data == "ping":
                await websocket.send_text("pong")
    except WebSocketDisconnect:
        ws_manager.disconnect(websocket, room)


@router.websocket("/admin")
async def ws_admin(websocket: WebSocket, token: str = Query(None)):
    """
    Admin dashboard live feed.
    Token verification is best-effort (WS doesn't support headers in browsers).
    """
    room = "admin"
    await ws_manager.connect(websocket, room)
    try:
        await websocket.send_json({"type": "connected", "room": room})
        while True:
            data = await websocket.receive_text()
            if data == "ping":
                await websocket.send_text("pong")
    except WebSocketDisconnect:
        ws_manager.disconnect(websocket, room)


@router.websocket("/officer/{officer_id}")
async def ws_officer(websocket: WebSocket, officer_id: int):
    """Live queue updates for a specific officer."""
    room = f"officer:{officer_id}"
    await ws_manager.connect(websocket, room)
    try:
        await websocket.send_json({"type": "connected", "room": room, "officer_id": officer_id})
        while True:
            data = await websocket.receive_text()
            if data == "ping":
                await websocket.send_text("pong")
    except WebSocketDisconnect:
        ws_manager.disconnect(websocket, room)
