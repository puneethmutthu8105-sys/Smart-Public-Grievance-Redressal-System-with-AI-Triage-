"""Home / landing page."""
import streamlit as st


def render():
    st.title("🏛️ Smart Public Grievance Redressal System")
    st.markdown("### *AI-powered civic complaint management for Bangalore*")
    st.markdown("---")

    col1, col2, col3 = st.columns(3)
    with col1:
        st.info("### 📝 Submit\nReport a civic issue — pothole, water leak, garbage, streetlight, and more.")
        if st.button("Submit a Complaint", use_container_width=True):
            st.session_state.page = "submit"
            st.rerun()
    with col2:
        st.info("### 🔍 Track\nTrack your complaint status in real-time using your ticket number.")
        if st.button("Track My Ticket", use_container_width=True):
            st.session_state.page = "track"
            st.rerun()
    with col3:
        st.info("### 🔑 Login\nOfficers and admins log in to manage and resolve grievances.")
        if st.button("Officer / Admin Login", use_container_width=True):
            st.session_state.page = "login"
            st.rerun()

    st.markdown("---")
    st.markdown("#### How it works")
    steps = {
        "1️⃣ Citizen submits": "File a complaint with optional photo and GPS location.",
        "2️⃣ AI Triage": "Claude AI classifies category, priority, urgency score and routes to the right department automatically.",
        "3️⃣ Officer resolves": "Assigned field officer updates status and uploads resolution photo.",
        "4️⃣ AI verifies": "Vision model compares before/after photos and auto-resolves if confident.",
        "5️⃣ Citizen confirms": "You get to confirm the fix or reopen if unsatisfied.",
    }
    for step, desc in steps.items():
        st.markdown(f"**{step}** — {desc}")

    st.markdown("---")
    st.markdown("#### Demo Accounts")
    col_a, col_b = st.columns(2)
    with col_a:
        st.code("Admin\nEmail: admin@bbmp.gov.in\nPassword: Admin@123")
    with col_b:
        st.code("Officer\nEmail: officer1@bbmp.gov.in\nPassword: Officer@123")
