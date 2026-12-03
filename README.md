# Smart Public Grievance Redressal System with AI Triage

A complete, production-ready MVP for citizens and city administrators to submit, track, and resolve civic complaints — with AI-powered classification, duplicate detection, geo-tagged photo verification, and predictive hotspot forecasting.

---

## Tech Stack

| Layer | Technology |
|---|---|
| **Frontend** | React 18 + Vite + TypeScript + Tailwind CSS |
| **Maps** | Leaflet + leaflet.markercluster |
| **Charts** | Recharts |
| **State** | Zustand + React Query (TanStack) |
| **Backend** | FastAPI (Python 3.11+), async SQLAlchemy |
| **Database** | SQLite (default) / PostgreSQL + PostGIS |
| **AI** | Anthropic Claude / Google Gemini (vision + text) |
| **Embeddings** | sentence-transformers (MiniLM-L6-v2) |
| **Auth** | JWT (access + refresh tokens, bcrypt) |
| **Live Updates** | WebSocket (FastAPI native) |

---

## Features

### Citizen App
- **Smart Complaint Submission** — title, description, category auto-suggest, address
- **Geo-Tagged Photo Capture** — in-app camera only, live GPS overlay at shutter, watermark burned in
- **Voice Input** — Web Speech API, interim results, multilingual (English + Kannada/Hindi)
- **Instant Ticket ID** — returned synchronously; AI runs in background
- **Live Status Tracking** — real-time WebSocket timeline, progress stepper
- **Resolution Verification** — citizen confirm/reject prompt when officer marks resolved

### AI Pipeline
- **Classification** — LLM returns `{category, department, priority, urgency_score 0-100, reasoning, sentiment}`
- **Priority Boosting** — location sensitivity (school/hospital), public safety risk, affected count, complaint age
- **Auto-routing** — matched to department by keyword; admin can override (every override logged)
- **Duplicate Detection** — 100 m radius + text embedding cosine similarity; child linked to parent, affected count incremented
- **Resolution Verification** — vision model compares before/after photo; auto-resolves if confidence ≥ 75%

### Admin Dashboard
- **KPI Strip** — open, resolved, SLA-breached, critical, today's submissions, avg resolution time
- **Live** — WebSocket pushes KPI refresh and row highlights on new triaged tickets
- **Ticket Table** — search, status/priority/category/ward filters, sortable columns, bulk assign
- **Map View** — Leaflet + clustered markers, priority-colored pins, hotspot circles, popup with ticket link
- **Charts** — category pie chart, resolution trend, department performance bar
- **SLA Scanner** — one-click force-check of all SLA deadlines

### Officer Dashboard
- **Assigned Ticket Queue** — filter by Assigned / In Progress / All
- **Live Notifications** — WebSocket `new_assignment` toast + auto-refetch
- **Resolution Upload** — in-app camera, GPS proximity check (≤ 50 m), AI vision verify
- **Status Control** — full status lifecycle with optional notes

### Hotspot Detection (Phase 5)
- **DBSCAN Clustering** — spatially clusters complaints within configurable epsilon radius
- **Moving Average Forecast** — 7-day volume prediction per cluster
- **Risk Scoring** — severity × trend ratio × cluster size
- **Plain-Language Reason** — "Drainage complaints up 3x near Indiranagar before monsoon"
- **Heatmap Circles** — overlaid on admin map

### Audit Chain (Phase 5)
- **Append-only event log** — every action (AI, human, system) is recorded
- **SHA-256 Hash Chain** — `hash = SHA256(prev_hash + payload)` — tamper-detectable
- **Full Audit Page** — per-event hash fingerprint, actor, IP, metadata expansion
- **Chain Verify Endpoint** — `GET /api/v1/tickets/{id}/audit` — backend recomputes all hashes

---

## Project Structure

```
Smart Public Grievance redressel system/
├── README.md
├── docs/
│   └── DEMO_SCRIPT.md
├── backend/
│   ├── .env.example
│   ├── requirements.txt
│   ├── grievance.db          ← seeded SQLite database (100 complaints)
│   ├── uploads/              ← geo-watermarked images
│   ├── app/
│   │   ├── main.py           ← FastAPI app + router registration
│   │   ├── api/routes/
│   │   │   ├── auth.py       ← register, login, refresh, me, officers
│   │   │   ├── tickets.py    ← full CRUD + AI pipeline + duplicates + audit
│   │   │   ├── dashboard.py  ← KPIs, charts, map, hotspots, departments
│   │   │   └── websocket.py  ← ticket/admin/officer WS rooms
│   │   ├── core/
│   │   │   ├── config.py     ← pydantic-settings (all from .env)
│   │   │   └── security.py   ← JWT + bcrypt + role guards
│   │   ├── db/session.py     ← async SQLAlchemy + get_db
│   │   ├── models/models.py  ← 7 ORM models + hash chain
│   │   ├── schemas/schemas.py← 25+ Pydantic schemas
│   │   └── services/
│   │       ├── ai_service.py         ← LLM classify + vision verify
│   │       ├── audit.py              ← SHA-256 hash chain logger
│   │       ├── duplicate_service.py  ← text embeddings + geo radius
│   │       ├── geo_service.py        ← GPS validation + watermark
│   │       ├── hotspot_service.py    ← DBSCAN + moving average forecast
│   │       ├── ticket_utils.py       ← ticket number gen + SLA calc
│   │       └── websocket_manager.py  ← room-based WS manager
│   └── scripts/seed.py       ← 100 Bangalore complaints seeded
├── frontend/
│   ├── public/manifest.json  ← PWA manifest
│   └── src/
│       ├── App.tsx           ← routes + role guards
│       ├── pages/
│       │   ├── HomePage.tsx
│       │   ├── LoginPage.tsx
│       │   ├── RegisterPage.tsx
│       │   ├── SubmitComplaintPage.tsx   ← multilingual, voice, GeoPhotoCapture
│       │   ├── TrackTicketPage.tsx       ← live WS, progress stepper, citizen verify
│       │   ├── AdminDashboardPage.tsx    ← KPIs, tabs, live WS
│       │   ├── OfficerDashboardPage.tsx  ← assigned queue, live WS
│       │   ├── TicketDetailPage.tsx      ← full detail + AI + resolution
│       │   └── AuditChainPage.tsx        ← per-ticket hash chain viewer
│       ├── components/
│       │   ├── citizen/
│       │   │   ├── GeoPhotoCapture.tsx           ← camera + GPS + watermark
│       │   │   ├── TicketTimeline.tsx             ← event timeline
│       │   │   ├── DuplicateWarning.tsx           ← duplicate banner
│       │   │   └── ResolutionVerificationPanel.tsx← after-photo + verify
│       │   ├── admin/
│       │   │   ├── AIClassificationCard.tsx       ← urgency bar, override
│       │   │   ├── AIOverrideModal.tsx            ← reason-required override
│       │   │   ├── TicketTable.tsx                ← filterable + bulk assign
│       │   │   ├── BulkAssignModal.tsx            ← assign N tickets
│       │   │   └── HotspotPanel.tsx               ← risk zones + forecast
│       │   ├── map/AdminMap.tsx                   ← Leaflet + clusters + hotspots
│       │   └── charts/
│       │       ├── CategoryPieChart.tsx
│       │       ├── ResolutionTrendChart.tsx
│       │       └── DepartmentPerfChart.tsx
│       └── services/
│           ├── api.ts         ← Axios + JWT interceptor
│           ├── websocket.ts   ← singleton wsClient + reconnect
│           └── types.ts       ← TypeScript types
```

---

## Quick Start

### 1. Prerequisites

```bash
# Python 3.11+
python3 --version

# Node 18+
node --version
```

### 2. Backend Setup

```bash
cd backend

# Create virtual environment
python3 -m venv venv
source venv/bin/activate   # Windows: venv\Scripts\activate

# Install dependencies
pip install -r requirements.txt

# Configure environment
cp .env.example .env
# Edit .env — add ANTHROPIC_API_KEY or GOOGLE_API_KEY (optional — works in mock mode without)

# Seed the database with 100 Bangalore complaints
python3 scripts/seed.py

# Start the server
uvicorn app.main:app --reload --port 8001
```

API docs at: http://localhost:8001/api/docs

### 3. Frontend Setup

```bash
cd frontend

npm install

# Start development server
npm run dev
```

App at: http://localhost:5173

### 4. Demo Accounts

| Role | Email | Password |
|---|---|---|
| Admin | admin@bbmp.gov.in | Admin@123 |
| Officer | officer1@bbmp.gov.in | Officer@123 |

Administrators can create additional officer accounts from the **Officers** tab in the admin dashboard. Officers sign in through the standard login page; their dashboard lists only tickets assigned to their account.

---

## Environment Variables (.env.example)

```env
# App
SECRET_KEY=change-me-in-production

# AI (at least one required for live AI; omit for mock mode)
ANTHROPIC_API_KEY=
GOOGLE_API_KEY=
AI_PROVIDER=mock   # anthropic | google | mock

# Database (default: SQLite)
DATABASE_URL=sqlite+aiosqlite:///./grievance.db
# PostgreSQL: postgresql+asyncpg://user:pass@localhost:5432/grievance

# File uploads
UPLOAD_DIR=./uploads
MAX_FILE_SIZE_MB=10
```

---

## Key API Endpoints

| Method | Path | Description |
|---|---|---|
| POST | `/api/v1/auth/register` | Public citizen registration |
| POST | `/api/v1/auth/login` | Login → JWT |
| POST | `/api/v1/auth/officers` | Create officer account (admin only) |
| POST | `/api/v1/tickets` | Submit complaint (multipart) |
| GET | `/api/v1/tickets/track/{number}` | Public ticket status (no auth) |
| PATCH | `/api/v1/tickets/{id}/status` | Update status |
| PATCH | `/api/v1/tickets/{id}/assign` | Assign officer |
| PATCH | `/api/v1/tickets/{id}/override` | AI override (admin, logged) |
| POST | `/api/v1/tickets/{id}/resolve` | Upload after-photo |
| POST | `/api/v1/tickets/{id}/citizen-verify` | Citizen confirm/reject |
| GET | `/api/v1/tickets/{id}/audit` | Audit chain + verify |
| GET | `/api/v1/dashboard/kpi` | KPIs |
| POST | `/api/v1/dashboard/hotspots/compute` | Run DBSCAN hotspot analysis |
| WS | `/ws/ticket/{id}` | Live ticket updates |
| WS | `/ws/admin` | Admin live feed |

---

## Running Tests

```bash
# Backend (import smoke test)
cd backend && source venv/bin/activate
python3 -c "from app.main import app; print('OK')"

# Frontend TypeScript check
cd frontend && npx tsc --noEmit

# Frontend production build
cd frontend && npm run build
```

---

## Production Checklist

- [ ] Set a strong `SECRET_KEY` in `.env`
- [ ] Switch `DATABASE_URL` to PostgreSQL + PostGIS
- [ ] Set `AI_PROVIDER=anthropic` and add `ANTHROPIC_API_KEY`
- [ ] Configure `SMTP_*` variables for email notifications
- [ ] Set up `nginx` reverse proxy for `/api/` and `/ws/`
- [ ] Enable HTTPS; update `ALLOWED_ORIGINS`
- [ ] Run `alembic` migrations instead of `create_all`
- [ ] Add Redis for multi-process WebSocket pub/sub
