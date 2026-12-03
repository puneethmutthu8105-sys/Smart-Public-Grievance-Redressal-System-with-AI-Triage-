"""Track Ticket page — public, no login required."""
import streamlit as st
import sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
from utils import api

STATUS_COLORS = {
    "Submitted": "🔵",
    "Triaged": "🟣",
    "Assigned": "🟡",
    "In Progress": "🟠",
    "Resolved": "🟢",
    "Verified": "✅",
    "Closed": "⚫",
    "Reopened": "🔴",
}

STATUS_STEPS = ["Submitted", "Triaged", "Assigned", "In Progress", "Resolved", "Verified", "Closed"]


def render():
    st.title("🔍 Track Your Complaint")
    st.markdown("Enter your ticket number to see real-time status updates.")
    st.markdown("---")

    col1, col2 = st.columns([3, 1])
    with col1:
        ticket_number = st.text_input("Ticket Number", placeholder="e.g. GR-20241203-0001",
                                      label_visibility="collapsed")
    with col2:
        track = st.button("Track", use_container_width=True, type="primary")

    if track or ticket_number:
        if not ticket_number.strip():
            st.warning("Please enter a ticket number.")
            return

        with st.spinner("Fetching ticket status…"):
            try:
                data = api.track_ticket(ticket_number.strip().upper())
            except Exception as e:
                st.error(f"Ticket not found: {e}")
                return

        # ── Ticket summary ────────────────────────────────────────────────
        status = data.get("status", "Unknown")
        icon = STATUS_COLORS.get(status, "⚪")

        st.markdown(f"## {icon} {data.get('title', '')}")
        st.caption(f"Ticket: `{data.get('ticket_number')}` | Category: {data.get('category', '—')} | Ward: {data.get('ward', '—')}")

        c1, c2, c3 = st.columns(3)
        with c1:
            st.metric("Status", f"{icon} {status}")
        with c2:
            st.metric("Priority", data.get("priority") or "Pending AI")
        with c3:
            submitted = data.get("created_at", "")[:10] if data.get("created_at") else "—"
            st.metric("Submitted", submitted)

        # ── Progress bar ──────────────────────────────────────────────────
        try:
            step_index = STATUS_STEPS.index(status)
            progress_pct = int((step_index / (len(STATUS_STEPS) - 1)) * 100)
        except ValueError:
            progress_pct = 0

        st.progress(progress_pct / 100, text=f"Progress: {status}")

        # ── Timeline ──────────────────────────────────────────────────────
        events = data.get("events", [])
        if events:
            st.markdown("---")
            st.subheader("📅 Timeline")
            for ev in reversed(events):
                action = ev.get("action", "").replace("_", " ").title()
                ts = ev.get("created_at", "")[:19].replace("T", " ") if ev.get("created_at") else ""
                actor = ev.get("actor_name") or ev.get("actor_role") or "System"
                new_val = ev.get("new_value") or ""

                with st.container():
                    col_t, col_d = st.columns([1, 3])
                    with col_t:
                        st.caption(ts)
                    with col_d:
                        st.markdown(f"**{action}** — *{actor}*")
                        if new_val:
                            st.caption(new_val)
                st.divider()
        else:
            st.info("No timeline events yet.")
