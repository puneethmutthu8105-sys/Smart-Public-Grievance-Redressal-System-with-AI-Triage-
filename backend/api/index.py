"""
Vercel serverless entrypoint.
Vercel's Python runtime expects a module-level `app` (ASGI/WSGI).
We simply re-export the FastAPI app instance from the main application.
"""
import sys
import os

# Make sure the backend root is on the path so `app.*` imports resolve
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from app.main import app  # noqa: F401, E402  — re-exported for Vercel
