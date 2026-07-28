
STORAGE_ENABLED = bool(SUPABASE_URL and SUPABASE_SERVICE_KEY)"""
Cloud file storage helper (Supabase Storage).

If SUPABASE_URL and SUPABASE_SERVICE_KEY are set (production), uploaded
files (PDF reports, raw datasets, raster outputs) are stored permanently
in a private Supabase Storage bucket instead of the local disk, which is
NOT persistent on most free hosting tiers.

If those environment variables are not set (local development), nothing
changes — app.py falls back to saving files on local disk exactly as
before.
"""

import os
import requests

SUPABASE_URL = os.environ.get("SUPABASE_URL", "").rstrip("/")
SUPABASE_SERVICE_KEY = os.environ.get("SUPABASE_SERVICE_KEY", "")
SUPABASE_BUCKET = os.environ.get("SUPABASE_BUCKET", "dissertation-files")



def _headers(content_type=None):
    headers = {"apikey": SUPABASE_SERVICE_KEY}
    if content_type:
        headers["Content-Type"] = content_type
    return headers


def upload_bytes(path, data, content_type="application/octet-stream"):
    """Uploads raw bytes to Supabase Storage at `path` inside the bucket."""
    url = f"{SUPABASE_URL}/storage/v1/object/{SUPABASE_BUCKET}/{path}"
    resp = requests.post(url, headers=_headers(content_type), data=data, params={"upsert": "true"})
    resp.raise_for_status()
    return path


def upload_bytes(path, data, content_type="application/octet-stream"):
    """Uploads raw bytes to Supabase Storage at `path` inside the bucket."""
    url = f"{SUPABASE_URL}/storage/v1/object/{SUPABASE_BUCKET}/{path}"
    resp = requests.post(url, headers=_headers(content_type), data=data, params={"upsert": "true"})
    if not resp.ok:
        raise Exception(f"Supabase storage upload failed ({resp.status_code}): {resp.text}")
    return path

def delete_object(path):
    """Deletes a file from Supabase Storage (best-effort, ignores errors)."""
    try:
        url = f"{SUPABASE_URL}/storage/v1/object/{SUPABASE_BUCKET}/{path}"
        requests.delete(url, headers=_headers())
    except Exception:
        pass
