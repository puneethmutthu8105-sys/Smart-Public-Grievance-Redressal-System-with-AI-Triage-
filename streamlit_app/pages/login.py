"""Login and Register page."""
import streamlit as st
import sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
from utils import api


def render():
    st.title("🔑 Login / Register")
    tab_login, tab_register = st.tabs(["Login", "Create Account"])

    # ── Login ─────────────────────────────────────────────────────────────────
    with tab_login:
        st.subheader("Sign in to your account")
        with st.form("login_form"):
            email = st.text_input("Email", placeholder="admin@bbmp.gov.in")
            password = st.text_input("Password", type="password")
            submitted = st.form_submit_button("Login", use_container_width=True)

        if submitted:
            if not email or not password:
                st.error("Please enter email and password.")
            else:
                try:
                    result = api.login(email, password)
                    st.session_state.access_token = result["access_token"]
                    st.session_state.user_role = result["role"]
                    st.session_state.user_name = result["full_name"]
                    st.session_state.user_id = result["user_id"]

                    role = result["role"]
                    if role == "admin":
                        st.session_state.page = "admin"
                    elif role == "officer":
                        st.session_state.page = "officer"
                    else:
                        st.session_state.page = "submit"

                    st.success(f"Welcome, {result['full_name']}!")
                    st.rerun()
                except Exception as e:
                    st.error(f"Login failed: {e}")

    # ── Register ──────────────────────────────────────────────────────────────
    with tab_register:
        st.subheader("Register as a Citizen")
        with st.form("register_form"):
            full_name = st.text_input("Full Name")
            email_r = st.text_input("Email")
            phone_r = st.text_input("Phone (optional)", placeholder="+91XXXXXXXXXX")
            password_r = st.text_input("Password", type="password",
                                       help="Minimum 8 characters")
            submitted_r = st.form_submit_button("Create Account", use_container_width=True)

        if submitted_r:
            if not full_name or not email_r or not password_r:
                st.error("Full name, email and password are required.")
            elif len(password_r) < 8:
                st.error("Password must be at least 8 characters.")
            else:
                try:
                    result = api.register(full_name, email_r, password_r, phone_r)
                    st.success(f"✅ Account created for {result['full_name']}! Please log in.")
                except Exception as e:
                    st.error(f"Registration failed: {e}")
