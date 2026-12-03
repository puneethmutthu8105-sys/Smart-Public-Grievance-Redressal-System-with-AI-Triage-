# Demo Script — Smart Public Grievance Redressal System
## End-to-End Walkthrough (~3 minutes)

---

### Setup (before demo)

```bash
# Terminal 1 — Backend
cd backend && source venv/bin/activate
uvicorn app.main:app --reload --port 8001

# Terminal 2 — Frontend
cd frontend && npm run dev
```

Open two browser tabs:
- **Tab A** — http://localhost:5173 (Citizen)
- **Tab B** — http://localhost:5173 (Admin — log in as admin@bbmp.gov.in / Admin@123)

---

## Minute 1 — Citizen submits a complaint with geo-tagged photo

### 1.1 — Open citizen app (Tab A)

Navigate to **Tab A** → click **"Report an Issue"** (or `/submit`).

**Show:** Homepage with track + submit CTAs, language switcher (EN/KN/HI).

---

### 1.2 — Voice input (optional demo)

Click the microphone icon. Speak:

> "There is a large pothole near the school gate on Residency Road causing accidents"

**Show:** Interim transcript appears word-by-word. Category auto-suggests "Pothole" once 3+ words are typed.

---

### 1.3 — Capture geo-tagged photo

Click **"Capture Photo"**. The in-app camera opens.

**Show:**
- Live GPS indicator in the camera overlay (green when accuracy ≤ 50 m)
- Photo timestamp watermark after capture
- If photo taken from gallery without EXIF GPS → warning banner shown

Fill remaining fields:
- Address: "Residency Road, near Clarence Public School"
- Ward: "Shivajinagar"

Click **Submit**.

**Show:** Ticket ID returned instantly (e.g. `GRV-20241203-XY7890`). Status: **Submitted**.

---

## Minute 2 — AI classification + duplicate detection + admin dashboard

### 2.1 — AI classification (background)

Wait 2–3 seconds. Refresh the track page (or watch the WebSocket push).

**Show:**
- Status changes: **Submitted → Triaged**
- Priority: **High** or **Critical** (school proximity boost)
- Urgency score: 70–90
- Department auto-routed: "BBMP Roads & Infrastructure"
- Sentiment: "Frustrated"
- AI reasoning: "School-zone pothole with public safety risk"

---

### 2.2 — Admin Dashboard (Tab B)

Switch to **Tab B** → Admin Dashboard.

**Show:**
- KPI strip: Open/Resolved/SLA-Breached counts
- "Live" indicator (green Wifi icon) — WebSocket connected
- Overview tab → category pie chart, resolution trend chart
- **Tickets tab** → new ticket visible, highlighted green (from WS event)

Filter by:
- Priority = Critical → shows all critical tickets
- Ward = Shivajinagar → narrow to that ward

**Show:** Sort by urgency_score descending. Click the new ticket.

---

### 2.3 — AI Classification Card + Override

On the ticket detail page, **show**:
- Purple AI Analysis card with urgency bar at 80%
- Safety Risk + Location Sensitive flags
- AI reasoning text
- "Overridden" badge absent (not yet overridden)

Click the **Override** button (pencil icon):
- Change priority to **Critical**
- Enter reason: "School zone — bump priority per policy"
- Click **Save Override**

**Show:** "Override Applied" orange badge appears. Audit trail records the change.

---

### 2.4 — Duplicate Detection

Go back and submit a second, nearly-identical complaint from Tab A:
- Title: "Huge pothole on Residency Road near school"
- Same category, same ward

**Show:** After AI runs (~3s), the second ticket shows:
- **Duplicate Warning banner** — "Linked to parent ticket GRV-…"
- Similarity score (e.g. 87%)
- Affected count on parent now shows "2 citizens affected"

---

## Minute 3 — Resolution verification + audit chain + hotspots

### 3.1 — Officer resolves the ticket (Tab B)

Log in as officer1@bbmp.gov.in / Officer@123 → **Officer Dashboard**.

**Show:** Assigned ticket queue, urgency score, SLA status.

Click the pothole ticket → **Resolution Verification Panel**.

Click **Open Camera for After-Photo**:
- Camera opens
- GPS acquires (shown ±Xm accuracy)
- Take photo
- Note: "Pothole filled with asphalt"

Click **Submit After-Photo**.

**Show:** "AI verification in progress…" → after ~3s:
- If AI_PROVIDER=mock → needs_review flag
- If live API → "Issue Appears Resolved" with 85% confidence green bar

---

### 3.2 — Citizen confirms resolution (Tab A)

Switch to **Tab A** → track the original ticket.

**Show:**
- Status: **Resolved**
- Green banner: "Issue marked as resolved"
- Two buttons: ✓ Confirm Resolved / ✗ Not Resolved

Click **✓ Confirm Resolved**.

**Show:** Status updates to **Closed**. Timeline shows "Citizen confirmed resolution".

---

### 3.3 — Audit Chain (Tab B)

On the ticket detail page, click **"Full Audit Chain →"** (bottom of event timeline).

**Show:** `AuditChainPage`:
- All events listed with sequence numbers
- Each event: timestamp, actor, role, IP address
- Hash fingerprint shown (e.g. `a3f9b2…`)
- Chain status banner: **Chain Integrity Verified** (green shield)
- For the AI override event: click ▼ to expand raw metadata (full LLM output visible)

---

### 3.4 — Hotspot Detection (Tab B)

Go to **Admin Dashboard → Hotspots tab**.

Click **🔄 Recompute**.

**Show:**
- DBSCAN runs on the last 90 days of geo-tagged tickets
- Clusters appear as cards:
  - Category + Ward
  - Risk Score bar (e.g. 72% — red)
  - 7-day forecast volume
  - Plain-language reason: "Drainage complaints up 3x near Koramangala before monsoon season"

Switch to **Map tab**.

**Show:**
- Clustered markers (numbers expand on zoom)
- Orange/red circles = hotspot zones
- Click a marker → popup with ticket link

---

## Summary (30 seconds)

| Feature | Demonstrated |
|---|---|
| Geo-tagged photo with GPS watermark | ✅ |
| Voice-to-text, multilingual | ✅ |
| AI classification with priority boosting | ✅ |
| Duplicate detection with similarity score | ✅ |
| Admin override — every change audited | ✅ |
| Resolution photo + AI vision check | ✅ |
| Citizen confirm/reject | ✅ |
| SHA-256 audit chain with integrity verify | ✅ |
| DBSCAN hotspot detection + 7-day forecast | ✅ |
| Live WebSocket updates throughout | ✅ |

---

## Useful Demo Shortcuts

```bash
# Recompute hotspots via API
curl -s -X POST http://localhost:8001/api/v1/dashboard/hotspots/compute \
  -H "Authorization: Bearer $ADMIN_TOKEN"

# Check SLA breaches
curl -s -X POST http://localhost:8001/api/v1/tickets/admin/check-sla \
  -H "Authorization: Bearer $ADMIN_TOKEN"

# Verify audit chain for ticket 1
curl -s http://localhost:8001/api/v1/tickets/1/audit \
  -H "Authorization: Bearer $ADMIN_TOKEN" | python3 -m json.tool
```
