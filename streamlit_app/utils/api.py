"""
API client — thin wrapper around the FastAPI backend.
All calls go to BASE_URL (default: http://localhost:8000).
"""
import os
import requests
import streamlit as st

BASE_URL = os.getenv("BACKEND_URL", "http://localhost:8000")
API = f"{BASE_URL}/api/v1"


def _headers(token: str | None = None) -> dict:
    h = {"Content-Type": "application/json"}
    if token:
        h["Authorization"] = f"Bearer {token}"
    return h


def _token() -> str | None:
    return st.session_state.get("access_token")


# ── Auth ──────────────────────────────────────────────────────────────────────

def login(email: str, password: str) -> dict:
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": password})
    r.raise_for_status()
    return r.json()


def register(full_name: str, email: str, password: str, phone: str = "") -> dict:
    payload = {"full_name": full_name, "email": email, "password": password,
               "role": "citizen", "phone": phone or None}
    r = requests.post(f"{API}/auth/register", json=payload)
    r.raise_for_status()
    return r.json()


def get_me() -> dict:
    r = requests.get(f"{API}/auth/me", headers=_headers(_token()))
    r.raise_for_status()
    return r.json()


def list_officers() -> list:
    r = requests.get(f"{API}/auth/officers", headers=_headers(_token()))
    r.raise_for_status()
    return r.json()


def create_officer(full_name: str, email: str, password: str, ward: str = "") -> dict:
    payload = {"full_name": full_name, "email": email, "password": password,
               "role": "officer", "ward": ward or None}
    r = requests.post(f"{API}/auth/officers", json=payload, headers=_headers(_token()))
    r.raise_for_status()
    return r.json()


# ── Tickets ───────────────────────────────────────────────────────────────────

def submit_ticket(title: str, description: str, category: str = "",
                  address: str = "", ward: str = "",
                  latitude: float = None, longitude: float = None,
                  photo_bytes: bytes = None, photo_name: str = None,
                  submitter_name: str = "", submitter_email: str = "",
                  submitter_phone: str = "") -> dict:
    data = {
        "title": title, "description": description,
        "category": category or None, "address": address or None,
        "ward": ward or None, "language": "en",
        "submitter_name": submitter_name or None,
        "submitter_email": submitter_email or None,
        "submitter_phone": submitter_phone or None,
    }
    if latitude is not None:
        data["latitude"] = str(latitude)
        data["longitude"] = str(longitude)

    files = {}
    if photo_bytes:
        files["photo"] = (photo_name or "photo.jpg", photo_bytes, "image/jpeg")

    headers = {}
    if _token():
        headers["Authorization"] = f"Bearer {_token()}"

    r = requests.post(f"{API}/tickets", data=data, files=files or None, headers=headers)
    r.raise_for_status()
    return r.json()


def track_ticket(ticket_number: str) -> dict:
    r = requests.get(f"{API}/tickets/track/{ticket_number}")
    r.raise_for_status()
    return r.json()


def list_tickets(status: str = None, priority: str = None, search: str = None,
                 category: str = None, limit: int = 100) -> list:
    params = {"limit": limit}
    if status:
        params["status"] = status
    if priority:
        params["priority"] = priority
    if search:
        params["search"] = search
    if category:
        params["category"] = category
    r = requests.get(f"{API}/tickets", params=params, headers=_headers(_token()))
    r.raise_for_status()
    return r.json()


def get_ticket(ticket_id: int) -> dict:
    r = requests.get(f"{API}/tickets/{ticket_id}", headers=_headers(_token()))
    r.raise_for_status()
    return r.json()


def update_status(ticket_id: int, status: str, note: str = "") -> dict:
    r = requests.patch(f"{API}/tickets/{ticket_id}/status",
                       json={"status": status, "note": note},
                       headers=_headers(_token()))
    r.raise_for_status()
    return r.json()


def assign_officer(ticket_id: int, officer_id: int, note: str = "") -> dict:
    r = requests.patch(f"{API}/tickets/{ticket_id}/assign",
                       json={"officer_id": officer_id, "note": note},
                       headers=_headers(_token()))
    r.raise_for_status()
    return r.json()


def check_sla() -> dict:
    r = requests.post(f"{API}/tickets/admin/check-sla", headers=_headers(_token()))
    r.raise_for_status()
    return r.json()


# ── Dashboard ─────────────────────────────────────────────────────────────────

def get_kpi() -> dict:
    r = requests.get(f"{API}/dashboard/kpi", headers=_headers(_token()))
    r.raise_for_status()
    return r.json()


def get_category_stats(days: int = 30) -> list:
    r = requests.get(f"{API}/dashboard/category-stats", params={"days": days},
                     headers=_headers(_token()))
    r.raise_for_status()
    return r.json()


def get_resolution_trend(days: int = 30) -> list:
    r = requests.get(f"{API}/dashboard/resolution-trend", params={"days": days},
                     headers=_headers(_token()))
    r.raise_for_status()
    return r.json()


def get_department_perf() -> list:
    r = requests.get(f"{API}/dashboard/department-performance", headers=_headers(_token()))
    r.raise_for_status()
    return r.json()


def get_departments() -> list:
    r = requests.get(f"{API}/dashboard/departments", headers=_headers(_token()))
    r.raise_for_status()
    return r.json()


def compute_hotspots() -> dict:
    r = requests.post(f"{API}/dashboard/hotspots/compute", headers=_headers(_token()))
    r.raise_for_status()
    return r.json()


def get_hotspots() -> list:
    r = requests.get(f"{API}/dashboard/hotspots", headers=_headers(_token()))
    r.raise_for_status()
    return r.json()
