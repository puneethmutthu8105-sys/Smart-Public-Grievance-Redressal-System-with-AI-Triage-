"""Submit Complaint page."""
import streamlit as st
import sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
from utils import api

CATEGORIES = [
    "", "Roads & Potholes", "Water Supply", "Drainage & Sewage",
    "Garbage & Waste", "Street Lights", "Encroachment",
    "Parks & Open Spaces", "Stray Animals", "Noise Pollution",
    "Building Violations", "Traffic", "Other",
]

WARDS = [
    "", "Indiranagar", "Koramangala", "Whitefield", "JP Nagar",
    "Jayanagar", "Rajajinagar", "Hebbal", "Yelahanka", "Electronic City",
    "HSR Layout", "BTM Layout", "Marathahalli", "Banashankari", "Other",
]


def render():
    st.title("📝 Submit a Complaint")
    st.markdown("Report a civic issue — your complaint will be AI-triaged and routed automatically.")
    st.markdown("---")

    with st.form("submit_form", clear_on_submit=False):
        col1, col2 = st.columns([2, 1])

        with col1:
            title = st.text_input("Title *", placeholder="e.g. Large pothole on 100 Feet Road")
            description = st.text_area("Description *", height=120,
                                       placeholder="Describe the issue in detail (min 10 characters)…")
            address = st.text_input("Address", placeholder="Full street address")

        with col2:
            category = st.selectbox("Category (AI will suggest if blank)", CATEGORIES)
            ward = st.selectbox("Ward", WARDS)
            st.markdown("**Location (optional)**")
            lat = st.number_input("Latitude", value=0.0, format="%.6f")
            lng = st.number_input("Longitude", value=0.0, format="%.6f")

        st.markdown("**Your Details** (skip if logged in)")
        c1, c2, c3 = st.columns(3)
        with c1:
            sub_name = st.text_input("Your Name")
        with c2:
            sub_email = st.text_input("Your Email")
        with c3:
            sub_phone = st.text_input("Your Phone")

        photo = st.file_uploader("📷 Attach Photo (optional)", type=["jpg", "jpeg", "png"])

        submitted = st.form_submit_button("🚀 Submit Complaint", use_container_width=True,
                                          type="primary")

    if submitted:
        if not title or not description:
            st.error("Title and description are required.")
            return
        if len(description.strip()) < 10:
            st.error("Description must be at least 10 characters.")
            return

        latitude = lat if lat != 0.0 else None
        longitude = lng if lng != 0.0 else None

        photo_bytes = photo.read() if photo else None
        photo_name = photo.name if photo else None

        with st.spinner("Submitting complaint and triggering AI triage…"):
            try:
                result = api.submit_ticket(
                    title=title, description=description,
                    category=category or "",
                    address=address, ward=ward,
                    latitude=latitude, longitude=longitude,
                    photo_bytes=photo_bytes, photo_name=photo_name,
                    submitter_name=sub_name, submitter_email=sub_email,
                    submitter_phone=sub_phone,
                )
                st.success(f"✅ Complaint submitted successfully!")
                st.balloons()

                ticket_num = result.get("ticket_number", "N/A")
                col_a, col_b = st.columns(2)
                with col_a:
                    st.metric("Ticket Number", ticket_num)
                with col_b:
                    st.metric("Status", result.get("status", "Submitted"))

                st.info(f"📋 **Save your ticket number:** `{ticket_num}`  \n"
                        f"Use it to track your complaint status anytime.")

                if result.get("priority"):
                    st.metric("AI Priority", result.get("priority", "—"))
                if result.get("ai_reasoning"):
                    with st.expander("🤖 AI Classification Details"):
                        st.write(result["ai_reasoning"])
                        if result.get("urgency_score") is not None:
                            st.progress(result["urgency_score"] / 100,
                                        text=f"Urgency Score: {result['urgency_score']}/100")

            except Exception as e:
                st.error(f"❌ Submission failed: {e}")
