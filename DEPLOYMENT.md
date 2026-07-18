# Deploying the Dissertation Geodatabase Online

This guide gets your system onto a public URL that anyone can open and
register/login from — no longer just your own computer.

We use two **free** services:
- **Supabase** — hosts your PostgreSQL + PostGIS database in the cloud
- **Render** — hosts your Flask backend (which now also serves the frontend,
  so the whole app is one URL)

---

## Part A — Move the database to Supabase

1. Go to **https://supabase.com**, sign up (free), click **New project**
2. Give it a name (e.g. `dissertation-gis`), set a database password
   (**save this password somewhere** — you'll need it), choose a region
   close to Tanzania (e.g. Europe), click **Create new project**
3. Wait ~2 minutes for it to provision
4. In the left sidebar, go to **SQL Editor** → **New query**
5. Enable PostGIS: paste and run:
   ```sql
   CREATE EXTENSION IF NOT EXISTS postgis;
   ```
6. Open `database/schema.sql` on your computer, copy all its content,
   paste into a new SQL Editor query, and **Run**
7. Do the same with `database/sample_data.sql` (optional — only if you
   want sample records) and `database/migration_output_layers.sql` is
   **not needed** here since `schema.sql` already includes those columns
   for a fresh database
8. Get your connection string: go to **Project Settings** (gear icon) →
   **Database** → under **Connection string**, choose **URI**, and copy it.
   It looks like:
   ```
   postgresql://postgres.xxxxxxxx:[YOUR-PASSWORD]@aws-0-xxxx.pooler.supabase.com:6543/postgres
   ```
   Replace `[YOUR-PASSWORD]` with the database password from step 2.
   **Save this full string** — it's your `DATABASE_URL` for Part C.

9. **Create a Storage bucket** (so uploaded files persist permanently,
   unlike Render's local disk): in the left sidebar, go to **Storage** →
   **New bucket** → name it `dissertation-files` → leave it **Private**
   (not public) → **Create bucket**.

10. Get your Storage credentials: go to **Project Settings** → **API**.
    Copy:
    - **Project URL** (e.g. `https://xxxxxxxx.supabase.co`) → this is `SUPABASE_URL`
    - **service_role** key (under "Project API keys" — click "Reveal") → this is `SUPABASE_SERVICE_KEY`

    ⚠️ The `service_role` key has full access to your project — never put
    it in frontend code or share it publicly. It only goes into Render's
    environment variables (Part C), which are private.

---

## Part B — Push your project to GitHub

1. On GitHub, click **New repository** (e.g. name it `dissertation-webgis`),
   keep it **Public** or **Private** (either works with Render), don't add
   a README (you already have one), click **Create repository**
2. On your computer, open a terminal **in your project's root folder**
   (`dissertation_webgis`, the one containing `backend`, `frontend`,
   `database`) and run:
   ```
   git init
   git add .
   git commit -m "Initial commit"
   git branch -M main
   git remote add origin https://github.com/YOUR-USERNAME/dissertation-webgis.git
   git push -u origin main
   ```
   (Replace `YOUR-USERNAME` with your actual GitHub username. If `git` is
   not recognized, install Git for Windows from git-scm.com first.)

---

## Part C — Deploy the backend (and frontend) on Render

1. Go to **https://render.com**, sign up (you can sign up with GitHub directly)
2. Click **New +** → **Web Service**
3. Connect your GitHub account if asked, then select your
   `dissertation-webgis` repository
4. Fill in:
   - **Name**: `dissertation-webgis` (this becomes part of your URL)
   - **Root Directory**: `backend`
   - **Runtime**: Python 3
   - **Build Command**: `pip install -r requirements.txt`
   - **Start Command**: `gunicorn app:app --bind 0.0.0.0:$PORT` (Render
     may auto-detect this from the `Procfile` — leave it if pre-filled)
   - **Instance Type**: **Starter** ($7/month) — keeps the service always
     on with no cold-start delay. (Choose **Free** instead if you'd
     rather not pay; everything else in this guide works the same either way.)
5. Scroll to **Environment Variables**, click **Add Environment Variable**,
   and add these one by one:
   | Key | Value |
   |---|---|
   | `DATABASE_URL` | the Supabase connection string from Part A step 8 |
   | `SECRET_KEY` | any long random text, e.g. `aru-gis-2026-a8f3k29xk` |
   | `FLASK_DEBUG` | `false` |
   | `SUPABASE_URL` | your Project URL from Part A step 10 |
   | `SUPABASE_SERVICE_KEY` | your service_role key from Part A step 10 |
   | `SUPABASE_BUCKET` | `dissertation-files` |

   Once `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` are set, the backend
   automatically stores every uploaded PDF report, raw dataset, and
   raster output in your Supabase Storage bucket instead of local disk —
   so your data survives restarts and redeploys permanently.
6. Click **Create Web Service**
7. Wait for the build/deploy logs to finish (a few minutes). If it fails,
   check the logs — the most common issue is a typo in `DATABASE_URL`.
8. Once live, Render gives you a URL like:
   ```
   https://dissertation-webgis.onrender.com
   ```
   **This is your public link.** Open it in a browser — you should see
   your Home page. Anyone with this link can register and log in.

---

## Notes and limitations

- **Cold start**: with the **Starter** instance type, this doesn't apply
  — the service stays on. (Only relevant if you choose the Free tier instead.)
- **Uploaded files**: persist permanently as long as `SUPABASE_URL` and
  `SUPABASE_SERVICE_KEY` are set in Render's environment variables — they
  are stored in your Supabase Storage bucket, not on Render's disk.
- **Local development**: without those two environment variables set on
  your own computer, the app automatically falls back to saving files in
  `backend/uploads/` exactly as before — no change needed for local testing.
- **Updating the live site**: whenever you want to push code changes,
  just `git add . && git commit -m "..." && git push` — Render
  automatically redeploys on every push to `main`.

---

## Local development still works

Running locally is now simpler than before — you only need **one**
terminal:
```
cd backend
venv\Scripts\activate
python app.py
```
Then open **http://localhost:5000** (not port 8000 anymore — Flask now
serves the frontend directly, so you no longer need
`python -m http.server 8000` at all).
