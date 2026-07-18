# Dissertation Geodatabase & WebGIS
**Web-Based Geospatial Framework for Integrating Research Metadata and Visualizing Dissertation Outputs**
Ardhi University — Final Year Project

This is a working 3-tier system:

```
frontend/   → Home, About, Login, Register, and the Leaflet.js Map dashboard
backend/    → Flask REST API (Python) with JWT-based authentication
database/   → PostgreSQL + PostGIS schema (includes a students table)
```

### Frontend pages
| File | Purpose |
|---|---|
| `index.html` | Home / landing page — full-bleed photo hero (Bootstrap 5) |
| `about.html` | About the project and its objectives |
| `login.html` | Student login (registration number + password) |
| `register.html` | Student registration (ARU reg number format required, e.g. `30607/T.2020`) |
| `map.html` | AdminLTE-style dashboard — sidebar navigation, stat cards, map, search — **requires login** |
| `submit.html` | Form for a student to submit their dissertation (details, shapefile, PDF report, raw datasets) — **requires login** |
| `add_layer.html` | Form for adding a raster (GeoTIFF) or vector (shapefile) output layer to one of the student's own dissertations — **requires login** |
| `auth.js` | Shared login/session helpers used by every page |
| `map.js` | Dashboard logic: map, clustering, search, filters, detail offcanvas, downloads, output layer visualization and swipe comparison |
| `submit.js` | Submission form logic |
| `add_layer.js` | Add Output Layer form logic |

### Visualizing and comparing output layers
Once a student has submitted a dissertation, they (and only they) can go to
**Add Output Layer** to attach processed research outputs to it — for
example an NDVI raster for 2020 and another for 2024, or a LULC vector
layer. Each layer is tagged with a **category** (e.g. NDVI, LULC, DEM,
Slope), a **year**, and whether it is **raster** (GeoTIFF) or **vector**
(zipped shapefile).

On the Map Dashboard, opening a dissertation's detail panel lists its
output layers. Each layer has:
- **View** — renders it on the map (raster layers are read directly in
  the browser with `georaster-layer-for-leaflet`, no GeoServer required;
  vector layers are rendered as styled GeoJSON with a popup showing every
  attribute from the original shapefile)
- **A** / **B** — assigns the layer to the swipe-comparison tool shown in
  the top-left of the map. Once both A and B are set, clicking **Compare**
  splits the map with a draggable slider (`leaflet-side-by-side`) so a
  researcher can directly compare, for example, NDVI 2020 vs NDVI 2024
  over the same study area.

### Submitting a dissertation
Any logged-in student can go to **Submit Dissertation** in the sidebar and
upload:
- Core details (title, abstract, year, department)
- Study area name/region/district **plus a zipped shapefile** (`.shp`,
  `.shx`, `.dbf`, and ideally `.prj`) — the backend parses this with
  `pyshp`/`shapely` and reprojects it to WGS 84 (EPSG:4326) automatically
  if a `.prj` is present
- Research metadata (CRS, data source, methodology, keywords, license)
- The full dissertation report as a **PDF**
- Optional raw datasets (CSV, GeoJSON, extra shapefile parts, imagery, etc.)

Once submitted, the record is **immediately visible** to every logged-in
student on the Map Dashboard — searchable, viewable on the map, and
downloadable (report + each raw dataset) from the detail panel.

Uploaded files are stored on the backend under `backend/uploads/reports/`
and `backend/uploads/datasets/` (created automatically on first run).

### UI framework
The interface is built on **Bootstrap 5** (cards, offcanvas, dropdowns, grid)
with **Bootstrap Icons**, re-themed with the project's forest-green and
brass color palette via CSS variable overrides in `style.css`. The map
dashboard follows an AdminLTE-style layout: a fixed sidebar for navigation,
a top navbar with a user menu, and card-based content (stat widgets,
filters, results list, map). The home page uses a full-bleed photo hero —
swap the `background-image` URL in `style.css` (`.hero-photo`) for an
actual Ardhi University campus photo before final submission.

### Access control
Only users who register with a valid Ardhi University registration number
(format `NNNNN/X.YYYY`, e.g. `30607/T.2020`) can create an account. All
dissertation data endpoints (`/api/dissertations`, `/api/departments`)
require a valid login token — visiting `map.html` without logging in
redirects straight to the login page.

---

## 1. Prerequisites (install once)

- **PostgreSQL** (13+) with **PostGIS** extension
- **Python** 3.9+
- A modern browser (Chrome/Firefox)

Check PostGIS is available:
```bash
psql --version
```

---

## 2. Set up the database

```bash
# 1. Create the database
createdb dissertation_gis

# 2. Load the schema (tables + spatial indexes)
psql -d dissertation_gis -f database/schema.sql

# 3. (Optional but recommended) Load sample data to test the map immediately
psql -d dissertation_gis -f database/sample_data.sql
```

> If you already had an earlier schema loaded, re-run the full reset:
> ```sql
> DROP SCHEMA public CASCADE;
> CREATE SCHEMA public;
> ```
> then re-run `schema.sql` and `sample_data.sql` again — this version adds
> a `students` table for login/registration, and an `uploaded_by` column
> on `dissertations` linking each record to the student who submitted it.
>
> **If you already have real submitted data you don't want to lose**
> (e.g. a dissertation you submitted through the app), don't reset —
> instead run `database/migration_output_layers.sql` once. It only adds
> the new columns needed for output-layer visualization and does not
> delete anything.

If `createdb`/`psql` ask for a password, use whatever you set for your local
`postgres` user during installation.

---

## 3. Set up and run the backend

```bash
cd backend
python -m venv venv
source venv/bin/activate        # Windows: venv\Scripts\activate
pip install -r requirements.txt
```

Edit the database credentials in `app.py` (or set environment variables) to
match your local PostgreSQL setup:

```python
DB_CONFIG = {
    "host": "localhost",
    "port": "5432",
    "dbname": "dissertation_gis",
    "user": "postgres",
    "password": "your_password_here",
}
```

Then run the API:
```bash
python app.py
```

You should see: `Running on http://127.0.0.1:5000`

---

## 4. Open the app

Flask now serves the frontend directly, so there is only **one** server to
run. Open your browser to:

**http://localhost:5000**

You should see the Home page. Log in or register, then continue to the
Map Dashboard, which shows the map centered on Ardhi University with
sample dissertation markers. Search, filter by department, or click a
marker/result to open the detail panel with metadata and linked raw
datasets.

> Want other people to access this over the internet instead of just your
> own computer? See **DEPLOYMENT.md** for a free step-by-step deployment
> guide (Supabase + Render).

---

## 5. How it maps to your objectives

| Objective | Where it lives |
|---|---|
| (i) User requirements | Informed the fields in `schema.sql` and the search/filter UI |
| (ii) Unified relational database linking reports ↔ multi-format raw datasets | `database/schema.sql` — `dissertations`, `study_areas`, `metadata`, `raw_datasets`, `outputs`, `data_lineage`, `dissertation_reports`, `layers` (all FK-linked, spatially indexed with PostGIS) |
| (iii) Web-GIS interface for visualization, search, retrieval | `frontend/` (Leaflet map + search UI) talking to `backend/app.py` (REST API returning GeoJSON) |

### Schema v2 tables at a glance
- **dissertations** — core record (title, author, abstract, year, department)
- **study_areas** — spatial footprint per dissertation (drives the map)
- **metadata** — CRS, data source, methodology, keywords, license
- **raw_datasets** — original files collected (shapefiles, imagery, CSV, etc.)
- **outputs** — derived products (maps, reports, diagrams)
- **data_lineage** — which raw dataset produced which output, and how
- **dissertation_reports** — the actual dissertation PDF
- **layers** — GIS layer catalog for GeoServer-style publishing

---

## 6. Next steps to extend this into your full system

1. **Add real data**: replace `sample_data.sql` with your actual dissertation
   records (or build a small admin form to insert them via the API).
2. **File upload**: add an endpoint to upload the actual PDF dissertation
   reports and raw dataset files (store path in `document_url` / `file_path`).
3. **GeoServer** (optional, matches your diagram): instead of the Flask API
   serving geometries directly, you can publish the PostGIS tables through
   GeoServer as WMS/WFS layers and consume them in Leaflet — useful if you
   want to demonstrate OGC-standard service publishing in your methodology.
4. **Authentication**: if only registered dissertators/admins should add
   records, add login before the POST/PUT endpoints (not included yet —
   this version is read-focused for search/visualization).
5. **Testing**: this is exactly your diagram's "system testing" → "does it
   function?" step — test search accuracy, map rendering, and metadata
   retrieval against your defined user requirements from objective (i).

---

## Troubleshooting

- **"Could not reach the API"** on the frontend → check the Flask server is
  running and `API_BASE` in `frontend/script.js` matches its address.
- **`psycopg2` install fails** → try `pip install psycopg2-binary` directly.
- **PostGIS extension error** → run `CREATE EXTENSION postgis;` manually
  while connected as a superuser: `psql -d dissertation_gis -c "CREATE EXTENSION postgis;"`
- **CORS errors in browser console** → confirm `flask-cors` is installed and
  `CORS(app)` is present in `app.py` (already included).
