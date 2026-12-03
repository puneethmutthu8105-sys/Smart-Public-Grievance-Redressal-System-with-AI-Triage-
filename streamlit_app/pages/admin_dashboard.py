"""Admin Dashboard page."""
import streamlit as st
import pandas as pd
import sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
from utils import api

PRIORITY_COLOR = {"Critical": "🔴", "High": "🟠", "Medium": "🟡", "Low": "🟢"}
STATUS_COLOR = {
    "Submitted": "🔵", "Triaged": "🟣", "Assigned": "🟡",
    "In Progress": "🟠", "Resolved": "🟢", "Verified": "✅",
    "Closed": "⚫", "Reopened": "🔴",
}


def render():
    st.title("📊 Admin Dashboard")
    st.markdown("Real-time overview of civic grievances across Bangalore.")

    # ── Refresh + SLA controls ────────────────────────────────────────────────
    col_r, col_s, _ = st.columns([1, 1, 4])
    with col_r:
        if st.button("🔄 Refresh", use_container_width=True):
            st.rerun()
    with col_s:
        if st.button("⏰ Check SLA", use_container_width=True):
            try:
                res = api.check_sla()
                st.toast(f"SLA check: {res.get('breached_count', 0)} newly breached", icon="⚠️")
            except Exception as e:
                st.error(f"SLA check failed: {e}")

    st.markdown("---")

    # ── KPI strip ─────────────────────────────────────────────────────────────
    try:
        kpi = api.get_kpi()
        c1, c2, c3, c4, c5, c6 = st.columns(6)
        c1.metric("🔵 Open", kpi["total_open"])
        c2.metric("✅ Resolved", kpi["total_resolved"])
        c3.metric("⚠️ SLA Breached", kpi["total_sla_breached"])
        c4.metric("🔴 Critical Open", kpi["critical_open"])
        c5.metric("📅 Today", kpi["todays_submissions"])
        avg = kpi.get("avg_resolution_hours")
        c6.metric("⏱️ Avg Resolve (hrs)", f"{avg:.1f}" if avg else "—")
    except Exception as e:
        st.error(f"Failed to load KPIs: {e}")

    st.markdown("---")

    # ── Tabs ──────────────────────────────────────────────────────────────────
    tab_tickets, tab_charts, tab_depts, tab_officers = st.tabs([
        "🎫 Tickets", "📈 Charts", "🏢 Departments", "👮 Officers"
    ])

    # ── Tickets tab ───────────────────────────────────────────────────────────
    with tab_tickets:
        st.subheader("All Tickets")
        f1, f2, f3, f4 = st.columns(4)
        with f1:
            status_filter = st.selectbox("Status", ["", "Submitted", "Triaged", "Assigned",
                                                      "In Progress", "Resolved", "Closed", "Reopened"])
        with f2:
            priority_filter = st.selectbox("Priority", ["", "Critical", "High", "Medium", "Low"])
        with f3:
            search_filter = st.text_input("Search", placeholder="Title or ticket#")
        with f4:
            cat_filter = st.text_input("Category", placeholder="Roads, Water…")

        try:
            tickets = api.list_tickets(
                status=status_filter or None,
                priority=priority_filter or None,
                search=search_filter or None,
                category=cat_filter or None,
                limit=200,
            )
        except Exception as e:
            st.error(f"Failed to load tickets: {e}")
            tickets = []

        if tickets:
            rows = []
            for t in tickets:
                rows.append({
                    "Ticket #": t.get("ticket_number", ""),
                    "Title": t.get("title", "")[:60],
                    "Status": f"{STATUS_COLOR.get(t.get('status',''), '⚪')} {t.get('status','')}",
                    "Priority": f"{PRIORITY_COLOR.get(t.get('priority',''), '⚪')} {t.get('priority') or '—'}",
                    "Category": t.get("category") or "—",
                    "Ward": t.get("ward") or "—",
                    "Dept": (t.get("department") or {}).get("name", "—")[:25],
                    "SLA ⚠️": "Yes" if t.get("sla_breached") else "",
                    "Citizens": t.get("affected_citizens_count", 1),
                    "Created": (t.get("created_at") or "")[:10],
                    "id": t.get("id"),
                })
            df = pd.DataFrame(rows)
            st.dataframe(df.drop(columns=["id"]), use_container_width=True, height=400)

            # ── Ticket detail expander ─────────────────────────────────────
            st.markdown("---")
            st.subheader("Manage Ticket")
            c_sel, c_act = st.columns([2, 2])
            with c_sel:
                ticket_opts = {r["Ticket #"]: r["id"] for r in rows}
                selected_num = st.selectbox("Select Ticket", list(ticket_opts.keys()))
                selected_id = ticket_opts.get(selected_num)

            if selected_id:
                try:
                    t = api.get_ticket(selected_id)
                    with st.expander(f"📋 {t['ticket_number']} — {t['title']}", expanded=True):
                        col_a, col_b = st.columns(2)
                        with col_a:
                            st.markdown(f"**Status:** {t.get('status')}")
                            st.markdown(f"**Priority:** {t.get('priority') or '—'}")
                            st.markdown(f"**Category:** {t.get('category') or '—'}")
                            st.markdown(f"**Ward:** {t.get('ward') or '—'}")
                            st.markdown(f"**Address:** {t.get('address') or '—'}")
                            if t.get("urgency_score") is not None:
                                st.progress(t["urgency_score"] / 100,
                                            text=f"Urgency: {t['urgency_score']}/100")
                        with col_b:
                            st.markdown(f"**Department:** {(t.get('department') or {}).get('name', '—')}")
                            st.markdown(f"**Officer:** {(t.get('assigned_officer') or {}).get('full_name', 'Unassigned')}")
                            st.markdown(f"**SLA Breached:** {'⚠️ Yes' if t.get('sla_breached') else 'No'}")
                            if t.get("ai_reasoning"):
                                st.caption(f"AI: {t['ai_reasoning'][:200]}")

                        st.markdown("**Description:**")
                        st.write(t.get("description", ""))

                        st.markdown("---")
                        col_s1, col_s2 = st.columns(2)
                        with col_s1:
                            st.markdown("**Update Status**")
                            new_status = st.selectbox("New Status",
                                ["Submitted", "Triaged", "Assigned", "In Progress",
                                 "Resolved", "Verified", "Closed", "Reopened"],
                                key=f"ns_{selected_id}")
                            note = st.text_input("Note (optional)", key=f"note_{selected_id}")
                            if st.button("Update Status", key=f"us_{selected_id}", type="primary"):
                                try:
                                    api.update_status(selected_id, new_status, note)
                                    st.success(f"Status updated to {new_status}")
                                    st.rerun()
                                except Exception as e:
                                    st.error(f"Update failed: {e}")

                        with col_s2:
                            st.markdown("**Assign Officer**")
                            try:
                                officers = api.list_officers()
                                officer_map = {o["full_name"]: o["id"] for o in officers}
                                sel_officer = st.selectbox("Officer", [""] + list(officer_map.keys()),
                                                           key=f"off_{selected_id}")
                                if st.button("Assign", key=f"asgn_{selected_id}"):
                                    if sel_officer:
                                        api.assign_officer(selected_id, officer_map[sel_officer])
                                        st.success(f"Assigned to {sel_officer}")
                                        st.rerun()
                                    else:
                                        st.warning("Select an officer first.")
                            except Exception as e:
                                st.error(f"Cannot load officers: {e}")
                except Exception as e:
                    st.error(f"Failed to load ticket: {e}")
        else:
            st.info("No tickets found with current filters.")

    # ── Charts tab ────────────────────────────────────────────────────────────
    with tab_charts:
        c_left, c_right = st.columns(2)

        with c_left:
            st.subheader("🍕 Category Distribution (30 days)")
            try:
                cats = api.get_category_stats(30)
                if cats:
                    df_cat = pd.DataFrame(cats)
                    st.bar_chart(df_cat.set_index("category")["count"])
                else:
                    st.info("No data yet.")
            except Exception as e:
                st.error(f"Chart error: {e}")

        with c_right:
            st.subheader("📈 Resolution Trend (30 days)")
            try:
                trend = api.get_resolution_trend(30)
                if trend:
                    df_trend = pd.DataFrame(trend)
                    df_trend = df_trend.set_index("date")
                    st.line_chart(df_trend[["submitted", "resolved"]])
                else:
                    st.info("No data yet.")
            except Exception as e:
                st.error(f"Chart error: {e}")

    # ── Departments tab ───────────────────────────────────────────────────────
    with tab_depts:
        st.subheader("🏢 Department Performance")
        try:
            depts = api.get_department_perf()
            if depts:
                rows_d = []
                for d in depts:
                    rows_d.append({
                        "Department": d["department"],
                        "Total": d["total"],
                        "Resolved": d["resolved"],
                        "Avg Resolve (hrs)": f"{d['avg_hours']:.1f}" if d.get("avg_hours") else "—",
                        "SLA Breach Rate": f"{d['sla_breach_rate']*100:.1f}%",
                    })
                st.dataframe(pd.DataFrame(rows_d), use_container_width=True)
            else:
                st.info("No department data yet.")
        except Exception as e:
            st.error(f"Failed: {e}")

    # ── Officers tab ──────────────────────────────────────────────────────────
    with tab_officers:
        st.subheader("👮 Officer Management")
        try:
            officers = api.list_officers()
            if officers:
                rows_o = [{
                    "Name": o["full_name"],
                    "Email": o["email"],
                    "Ward": o.get("ward") or "—",
                    "Active": "✅" if o["is_active"] else "❌",
                } for o in officers]
                st.dataframe(pd.DataFrame(rows_o), use_container_width=True)
            else:
                st.info("No officers yet.")
        except Exception as e:
            st.error(f"Failed: {e}")

        st.markdown("---")
        st.subheader("➕ Create Officer Account")
        with st.form("create_officer"):
            co_name = st.text_input("Full Name")
            co_email = st.text_input("Email")
            co_pwd = st.text_input("Password", type="password")
            co_ward = st.text_input("Ward (optional)")
            submitted_co = st.form_submit_button("Create Officer", type="primary")

        if submitted_co:
            if not co_name or not co_email or not co_pwd:
                st.error("Name, email and password are required.")
            else:
                try:
                    api.create_officer(co_name, co_email, co_pwd, co_ward)
                    st.success(f"Officer {co_name} created successfully!")
                    st.rerun()
                except Exception as e:
                    st.error(f"Failed: {e}")
