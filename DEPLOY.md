# Vercel Deployment Guide

This project is a **monorepo** with two separate deployments:

| Service | Directory | Vercel Project |
|---------|-----------|---------------|
| Frontend (React + Vite) | `frontend/` | `grievance-frontend` |
| Backend (FastAPI) | `backend/` | `grievance-backend` |

---

## Prerequisites

- [Vercel account](https://vercel.com/signup) (free tier works)
- Vercel CLI: `npm i -g vercel` (or use the Vercel dashboard)
- A PostgreSQL database (e.g. [Neon](https://neon.tech), [Supabase](https://supabase.com), or [Railway](https://railway.app) — SQLite won't persist on serverless)

---

## ⚠️ Important Limitations on Vercel

| Concern | Details |
|---------|---------|
| **WebSockets** | Vercel serverless functions do **not** support persistent WebSocket connections. The `/ws/*` routes will not work. For real-time updates, replace with [Vercel's server-sent events](https://vercel.com/docs/functions/streaming) or use a dedicated server (Railway / Render). |
| **Bundle size** | Vercel Python functions have a **50 MB compressed** limit. Some heavy deps (`sentence-transformers`, `prophet`, `scikit-learn`) may push you over. Slim the requirements or move AI/ML logic to a separate worker. |
| **File uploads** | The local `./uploads` directory is ephemeral on serverless. Use an object store (S3, Cloudflare R2, Supabase Storage) for persistent file storage. |
| **Background workers** | Celery workers cannot run on Vercel. Move background tasks to a separate process on Railway/Render, or use Vercel Cron + queues. |

---

## Step 1 — Deploy the Backend

### 1a. Create the Vercel project

```bash
cd backend
vercel
# → Set up project name: grievance-backend
# → Framework: Other
# → Build command: (leave empty)
# → Output directory: (leave empty)
```

### 1b. Set environment variables in the Vercel dashboard

Go to **grievance-backend → Settings → Environment Variables** and add:

| Variable | Value |
|----------|-------|
| `DATABASE_URL` | `postgresql+asyncpg://user:pass@host:5432/grievance` |
| `SECRET_KEY` | Run `python -c "import secrets; print(secrets.token_urlsafe(64))"` |
| `ALLOWED_ORIGINS` | `["https://grievance-frontend.vercel.app"]` |
| `AI_PROVIDER` | `anthropic` or `google` or `mock` |
| `ANTHROPIC_API_KEY` | `sk-ant-...` (if using Anthropic) |
| `GOOGLE_API_KEY` | `AIza...` (if using Google) |
| `ALGORITHM` | `HS256` |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | `480` |
| `REFRESH_TOKEN_EXPIRE_DAYS` | `30` |
| `UPLOAD_DIR` | `/tmp/uploads` (ephemeral; switch to S3 for persistence) |
| `DEBUG` | `false` |

### 1c. Deploy

```bash
vercel --prod
```

Note the backend URL, e.g. `https://grievance-backend.vercel.app`.

---

## Step 2 — Deploy the Frontend

### 2a. Create the Vercel project

```bash
cd frontend
vercel
# → Set up project name: grievance-frontend
# → Framework: Vite
# → Build command: npm run build
# → Output directory: dist
```

### 2b. Set environment variables

Go to **grievance-frontend → Settings → Environment Variables** and add:

| Variable | Value |
|----------|-------|
| `VITE_API_URL` | `https://grievance-backend.vercel.app` (your backend URL from Step 1c) |

### 2c. Deploy

```bash
vercel --prod
```

---

## Step 3 — Update Backend CORS

After the frontend is deployed (e.g. `https://grievance-frontend.vercel.app`), update the backend's `ALLOWED_ORIGINS` env var in the Vercel dashboard:

```
["https://grievance-frontend.vercel.app"]
```

Then redeploy the backend:

```bash
cd backend && vercel --prod
```

---

## Local Development (unchanged)

```bash
# Terminal 1 — backend
cd backend
cp .env.example .env   # fill in your values
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8001

# Terminal 2 — frontend
cd frontend
npm install
npm run dev            # proxies /api → localhost:8001 automatically
```

---

## Alternative: Deploy Backend on Railway / Render

If you need WebSockets, background workers, or persistent storage, deploy the backend on a **persistent server** instead:

- **[Railway](https://railway.app)**: `railway up` from `backend/`, set env vars in dashboard.
- **[Render](https://render.com)**: Create a "Web Service", point to `backend/`, set start command `uvicorn app.main:app --host 0.0.0.0 --port $PORT`.

The frontend can still be deployed on Vercel — just set `VITE_API_URL` to the Railway/Render backend URL.
