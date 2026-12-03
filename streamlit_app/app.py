"""
Smart Public Grievance Redressal System — Streamlit Frontend
Entry point: streamlit run streamlit_app/app.py
"""
import streamlit as st

st.set_page_config(
    page_title="Smart Grievance System",
    page_icon="🏛️",
    layout="wide",
    initial_sidebar_state="expanded",
)

# ── Session defaults ──────────────────────────────────────────────────────────
for key, default in [
    ("access_token", None),
    ("user_role", None),
    ("user_name", None),
    ("user_id", None),
    ("page", "home"),
]:
    if key not in st.session_state:
        st.session_state[key] = default

# ── Sidebar navigation ────────────────────────────────────────────────────────
with st.sidebar:
    st.image("https://upload.wikimedia.org/wikipedia/commons/thumb/5/55/Emblem_of_India.svg/150px-Emblem_of_India.svg.png", width=70)
    st.title("🏛️ Grievance Portal")
    st.markdown("---")

    if st.session_state.access_token:
        role = st.session_state.user_role
        name = st.session_state.user_name
        st.success(f"👤 {name}  \n`{role.upper()}`")
        st.markdown("---")

        nav_options = ["🏠 Home", "📝 Submit Complaint", "🔍 Track Ticket"]
        if role == "admin":
            nav_options += ["📊 Admin Dashboard", "🔥 Hotspots"]
        if role in ("admin", "officer"):
            nav_options += ["📋 Officer Dashboard"]
        nav_options += ["🚪 Logout"]

        choice = st.radio("Navigate", nav_options, label_visibility="collapsed")

        if choice == "🏠 Home":
            st.session_state.page = "home"
        elif choice == "📝 Submit Complaint":
            st.session_state.page = "submit"
        elif choice == "🔍 Track Ticket":
            st.session_state.page = "track"
        elif choice == "📊 Admin Dashboard":
            st.session_state.page = "admin"
        elif choice == "🔥 Hotspots":
            st.session_state.page = "hotspots"
        elif choice == "📋 Officer Dashboard":
            st.session_state.page = "officer"
        elif choice == "🚪 Logout":
            for k in ["access_token", "user_role", "user_name", "user_id"]:
                st.session_state[k] = None
            st.session_state.page = "home"
            st.rerun()
    else:
        nav_options = ["🏠 Home", "📝 Submit Complaint", "🔍 Track Ticket", "🔑 Login / Register"]
        choice = st.radio("Navigate", nav_options, label_visibility="collapsed")
        if choice == "🏠 Home":
            st.session_state.page = "home"
        elif choice == "📝 Submit Complaint":
            st.session_state.page = "submit"
        elif choice == "🔍 Track Ticket":
            st.session_state.page = "track"
        elif choice == "🔑 Login / Register":
            st.session_state.page = "login"

    st.markdown("---")
    st.caption("Smart Grievance System v1.0")
    st.caption("🔗 [API Docs](http://localhost:8000/api/docs)")

# ── Page router ───────────────────────────────────────────────────────────────
page = st.session_state.page

if page == "home":
    from pages.home import render
    render()
elif page == "login":
    from pages.login import render
    render()
elif page == "submit":
    from pages.submit_complaint import render
    render()
elif page == "track":
    from pages.track_ticket import render
    render()
elif page == "admin":
    if st.session_state.user_role == "admin":
        from pages.admin_dashboard import render
        render()
    else:
        st.error("⛔ Admin access required.")
elif page == "hotspots":
    if st.session_state.user_role == "admin":
        from pages.hotspots import render
        render()
    else:
        st.error("⛔ Admin access required.")
elif page == "officer":
    if st.session_state.user_role in ("admin", "officer"):
        from pages.officer_dashboard import render
        render()
    else:
        st.error("⛔ Officer or Admin access required.")
