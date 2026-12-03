"""Officer Dashboard page."""
import streamlit as st
import pandas as pd
import sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
from utils import api

STATUS_COLOR = {
    "Submitted": "🔵", "Triaged": "🟣", "Assigned": "🟡",
    "In Progress": "🟠", "Resolved": "🟢", "Verified": "✅",
    "Closed": "⚫", "Reopened": "🔴",
}
PRIORITY_COLOR = {"Critical": "🔴", "High": "🟠", "Medium": "🟡", "Low": "🟢"}


def render():
    st.title("📋 Officer Dashboard")
    role = st.session_state.get("user_role", "officer")
    st.markdown(f"Welcome back, **{st.session_state.get('user_name', '')}** ({role})")
    st.markdown("---")

    # ── Filters + Refresh ─────────────────────────────────────────────────────
    col_f1, col_f2, col_refresh = st.columns([2, 2, 1])
    with col_f1:
        status_filter = st.selectbox("Filter by Status",
            ["", "Assigned", "In Progress", "Submitted", "Triaged", "Reopened", "Resolved"])
    with col_f2:
        priority_filter = st.selectbox("Filter by Priority",
            ["", "Critical", "High", "Medium", "Low"])
    with col_refresh:
        st.markdown("<br>", unsafe_allow_html=True)
        if st.button("🔄 Refresh", use_container_width=True):
            st.rerun()

    # ── Load tickets ──────────────────────────────────────────────────────────
    try:
        tickets = api.list_tickets(
            status=status_filter or None,
            priority=priority_filter or None,
            limit=100,
        )
    except Exception as e:
        st.error(f"Failed to load tickets: {e}")
        return

    if not tickets:
        st.info("✅ No tickets found with the current filter.")
        return

    # ── Summary strip ─────────────────────────────────────────────────────────
    total = len(tickets)
    critical = sum(1 for t in tickets if t.get("priority") == "Critical")
    sla_breach = sum(1 for t in tickets if t.get("sla_breached"))
    in_prog = sum(1 for t in tickets if t.get("status") == "In Progress")

    c1, c2, c3, c4 = st.columns(4)
    c1.metric("Total Assigned", total)
    c2.metric("🔴 Critical", critical)
    c3.metric("⚠️ SLA Breached", sla_breach)
    c4.metric("🔧 In Progress", in_prog)
    st.markdown("---")

    # ── Ticket list ───────────────────────────────────────────────────────────
    rows = []
    for t in tickets:
        rows.append({
            "Ticket #": t.get("ticket_number", ""),
            "Title": t.get("title", "")[:55],
            "Status": f"{STATUS_COLOR.get(t.get('status',''), '⚪')} {t.get('status','')}",
            "Priority": f"{PRIORITY_COLOR.get(t.get('priority',''), '⚪')} {t.get('priority') or '—'}",
            "Category": t.get("category") or "—",
            "Ward": t.get("ward") or "—",
            "SLA": "⚠️" if t.get("sla_breached") else "✅",
            "Created": (t.get("created_at") or "")[:10],
            "_id": t.get("id"),
        })

    df = pd.DataFrame(rows)
    st.dataframe(df.drop(columns=["_id"]), use_container_width=True, height=320)

    # ── Ticket action panel ───────────────────────────────────────────────────
    st.markdown("---")
    st.subheader("🔧 Update Ticket")

    ticket_opts = {r["Ticket #"]: r["_id"] for r in rows}
    selected_num = st.selectbox("Select a ticket to manage", list(ticket_opts.keys()))
    selected_id = ticket_opts.get(selected_num)

    if selected_id:
        try:
            t = api.get_ticket(selected_id)
        except Exception as e:
            st.error(f"Cannot load ticket: {e}")
            return

        col_info, col_action = st.columns([3, 2])

        with col_info:
            st.markdown(f"**{t['ticket_number']}** — {t['title']}")
            st.markdown(f"**Status:** {t.get('status')} | **Priority:** {t.get('priority') or '—'}")
            st.markdown(f"**Category:** {t.get('category') or '—'} | **Ward:** {t.get('ward') or '—'}")
            if t.get("address"):
                st.markdown(f"**Address:** {t['address']}")
            if t.get("description"):
                with st.expander("Description"):
                    st.write(t["description"])
            if t.get("urgency_score") is not None:
                st.progress(t["urgency_score"] / 100, text=f"AI Urgency: {t['urgency_score']}/100")
            if t.get("ai_reasoning"):
                with st.expander("🤖 AI Reasoning"):
                    st.write(t["ai_reasoning"])

        with col_action:
            st.markdown("**Update Status**")
            new_status = st.selectbox("New Status",
                ["In Progress", "Resolved", "Assigned", "Reopened", "Closed"],
                key=f"officer_ns_{selected_id}")
            note = st.text_area("Progress Note", height=80, key=f"officer_note_{selected_id}",
                                placeholder="Describe the action taken…")
            if st.button("✅ Update Status", key=f"officer_upd_{selected_id}", type="primary",
                         use_container_width=True):
                try:
                    api.update_status(selected_id, new_status, note)
                    st.success(f"Updated to **{new_status}**")
                    st.rerun()
                except Exception as e:
                    st.error(f"Update failed: {e}")

        # ── Event timeline ────────────────────────────────────────────────
        events = t.get("events", [])
        if events:
            st.markdown("---")
            st.subheader("📅 Activity Timeline")
            for ev in reversed(events[-10:]):  # show last 10
                action = ev.get("action", "").replace("_", " ").title()
                ts = (ev.get("created_at") or "")[:19].replace("T", " ")
                actor = ev.get("actor_name") or ev.get("actor_role") or "System"
                new_val = ev.get("new_value") or ""
                col_ts, col_ev = st.columns([1, 3])
                with col_ts:
                    st.caption(ts)
                with col_ev:
                    st.markdown(f"**{action}** — *{actor}*")
                    if new_val:
                        st.caption(new_val[:120])
                st.divider()
