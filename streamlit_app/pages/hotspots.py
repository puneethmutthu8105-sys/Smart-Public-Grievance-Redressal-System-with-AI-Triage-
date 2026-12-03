"""Hotspot / AI Forecast page — admin only."""
import streamlit as st
import pandas as pd
import sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
from utils import api


def render():
    st.title("🔥 Hotspot Detection & Forecasting")
    st.markdown("DBSCAN spatial clustering + 7-day moving-average volume forecast.")
    st.markdown("---")

    col_compute, col_refresh, _ = st.columns([1, 1, 4])
    with col_compute:
        if st.button("⚡ Run Analysis", type="primary", use_container_width=True):
            with st.spinner("Running DBSCAN clustering and forecast…"):
                try:
                    result = api.compute_hotspots()
                    st.success(result.get("message", "Done"))
                    st.rerun()
                except Exception as e:
                    st.error(f"Failed: {e}")
    with col_refresh:
        if st.button("🔄 Refresh", use_container_width=True):
            st.rerun()

    # ── Load hotspots ─────────────────────────────────────────────────────────
    try:
        hotspots = api.get_hotspots()
    except Exception as e:
        st.error(f"Failed to load hotspots: {e}")
        return

    if not hotspots:
        st.info("No hotspot data yet. Click **Run Analysis** to compute.")
        return

    st.markdown(f"### {len(hotspots)} Active Risk Zones")

    for hs in hotspots[:10]:
        risk = hs.get("risk_score") or 0
        risk_pct = min(int(risk * 100), 100)
        icon = "🔴" if risk >= 0.7 else "🟠" if risk >= 0.4 else "🟡"

        with st.expander(
            f"{icon} {hs.get('ward') or 'Unknown Ward'} — {hs.get('category') or 'Mixed'} "
            f"(Risk: {risk_pct}%)"
        ):
            col_a, col_b, col_c = st.columns(3)
            with col_a:
                st.metric("Complaints", hs.get("complaint_count", 0))
            with col_b:
                st.metric("7-day Forecast", hs.get("predicted_volume") or "—")
            with col_c:
                st.metric("Radius (km)", f"{hs.get('radius_km', 0):.2f}")

            st.progress(risk_pct / 100, text=f"Risk Score: {risk_pct}%")

            if hs.get("reason"):
                st.info(f"💡 {hs['reason']}")

            if hs.get("center_lat") and hs.get("center_lng"):
                st.caption(f"📍 Center: {hs['center_lat']:.4f}, {hs['center_lng']:.4f}")

            gen_at = (hs.get("generated_at") or "")[:19].replace("T", " ")
            st.caption(f"Generated: {gen_at}")

    # ── Summary table ─────────────────────────────────────────────────────────
    st.markdown("---")
    st.subheader("All Hotspots")
    rows = [{
        "Ward": hs.get("ward") or "—",
        "Category": hs.get("category") or "—",
        "Complaints": hs.get("complaint_count", 0),
        "7-day Forecast": hs.get("predicted_volume") or "—",
        "Risk Score": f"{(hs.get('risk_score') or 0)*100:.0f}%",
        "Reason": (hs.get("reason") or "")[:80],
    } for hs in hotspots]
    st.dataframe(pd.DataFrame(rows), use_container_width=True)
