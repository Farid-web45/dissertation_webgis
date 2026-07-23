"""
Backend REST API — Dissertation Geodatabase & WebGIS
Ardhi University | Web-Based Geospatial Framework for Integrating
Research Metadata and Visualizing Dissertation Outputs

Schema v2 — matches student ER diagram:
dissertations, study_areas, metadata, raw_datasets, outputs,
data_lineage, dissertation_reports, layers

Run:
    pip install -r requirements.txt
    python app.py
Server starts at http://localhost:5000
"""

import json
import os
import re
import datetime
import uuid
import zipfile
import tempfile
import shutil
from functools import wraps

from flask import Flask, jsonify, request, send_file, send_from_directory
from flask_cors import CORS
import psycopg2
import psycopg2.extras
import jwt
from werkzeug.security import generate_password_hash, check_password_hash
from werkzeug.utils import secure_filename
import shapefile  # pyshp
from shapely.geometry import shape, mapping
from shapely.ops import unary_union, transform as shapely_transform
import pyproj
from io import BytesIO

import storage

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
FRONTEND_DIR = os.path.join(BASE_DIR, "..", "frontend")

app = Flask(__name__, static_folder=FRONTEND_DIR, static_url_path="")
CORS(app)


@app.route("/")
def serve_index():
    return send_from_directory(FRONTEND_DIR, "index.html")


# ---------------------------------------------------------------------
# File storage — uploaded reports and datasets are saved here
# NOTE: on free hosting tiers (e.g. Render's free plan) this folder is
# NOT persistent — uploaded files may be lost when the service restarts
# or redeploys. This is fine for a demo/defense; for permanent storage,
# use a cloud storage bucket instead.
# ---------------------------------------------------------------------
UPLOAD_FOLDER = os.path.join(BASE_DIR, "uploads")
REPORTS_FOLDER = os.path.join(UPLOAD_FOLDER, "reports")
DATASETS_FOLDER = os.path.join(UPLOAD_FOLDER, "datasets")
OUTPUTS_FOLDER = os.path.join(UPLOAD_FOLDER, "outputs")
for folder in (UPLOAD_FOLDER, REPORTS_FOLDER, DATASETS_FOLDER, OUTPUTS_FOLDER):
    os.makedirs(folder, exist_ok=True)

app.config["MAX_CONTENT_LENGTH"] = 200 * 1024 * 1024  # 200 MB upload limit

# ---------------------------------------------------------------------
# Database connection settings
# Locally: edit DB_CONFIG below (or set the DB_* environment variables).
# In production (Render/Supabase/etc.): set a single DATABASE_URL
# environment variable instead — it takes priority automatically.
# ---------------------------------------------------------------------
DATABASE_URL = os.environ.get("DATABASE_URL")

DB_CONFIG = {
    "host": os.environ.get("DB_HOST", "localhost"),
    "port": os.environ.get("DB_PORT", "5432"),
    "dbname": os.environ.get("DB_NAME", "dissertation_gis"),
    "user": os.environ.get("DB_USER", "postgres"),
    "password": os.environ.get("DB_PASSWORD", "NewPassword123"),
}


def get_connection():
    if DATABASE_URL:
        return psycopg2.connect(DATABASE_URL, sslmode="require")
    return psycopg2.connect(**DB_CONFIG)


def dict_cursor(conn):
    return conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)


def parse_shapefile_zip_to_wkt(zip_file_storage):
    """
    Accepts a Werkzeug FileStorage object containing a zipped shapefile
    (.shp, .shx, .dbf, and ideally .prj). Returns (wkt_geometry_in_4326, error_message).
    If the .prj is missing, WGS84 (EPSG:4326) is assumed.
    """
    tmp_dir = tempfile.mkdtemp(prefix="shp_upload_")
    try:
        zip_path = os.path.join(tmp_dir, "upload.zip")
        zip_file_storage.save(zip_path)

        try:
            with zipfile.ZipFile(zip_path, "r") as z:
                z.extractall(tmp_dir)
        except zipfile.BadZipFile:
            return None, "The study area file must be a valid .zip archive containing your shapefile."

        shp_path = None
        for root, _dirs, files in os.walk(tmp_dir):
            for fname in files:
                if fname.lower().endswith(".shp"):
                    shp_path = os.path.join(root, fname)
                    break
            if shp_path:
                break

        if not shp_path:
            return None, "No .shp file was found inside the uploaded zip. Make sure it contains .shp, .shx, and .dbf files."

        base = shp_path[:-4]
        prj_path = base + ".prj"

        try:
            reader = shapefile.Reader(shp_path)
            shapes = [shape(s.__geo_interface__) for s in reader.shapes()]
        except Exception as e:
            return None, f"Could not read the shapefile: {e}"

        if not shapes:
            return None, "The shapefile does not contain any geometries."

        geom = unary_union(shapes) if len(shapes) > 1 else shapes[0]

        # Reproject to WGS84 (EPSG:4326) if a .prj file with a different CRS is present
        if os.path.exists(prj_path):
            try:
                with open(prj_path, "r") as f:
                    source_crs = pyproj.CRS.from_wkt(f.read())
                if source_crs.to_epsg() != 4326:
                    transformer = pyproj.Transformer.from_crs(source_crs, pyproj.CRS.from_epsg(4326), always_xy=True)
                    geom = shapely_transform(transformer.transform, geom)
            except Exception:
                pass  # fall back to assuming the data is already in WGS84

        return geom.wkt, None
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def parse_shapefile_zip_to_geojson(zip_file_storage):
    """
    Like parse_shapefile_zip_to_wkt, but preserves every feature's geometry
    AND its attribute fields (e.g. land-use class) as a GeoJSON
    FeatureCollection, reprojected to WGS 84. Used for vector output
    layers (e.g. LULC polygons) where per-feature attributes matter for
    styling/legend, unlike the single-geometry study area.
    """
    tmp_dir = tempfile.mkdtemp(prefix="shp_output_")
    try:
        zip_path = os.path.join(tmp_dir, "upload.zip")
        zip_file_storage.save(zip_path)

        try:
            with zipfile.ZipFile(zip_path, "r") as z:
                z.extractall(tmp_dir)
        except zipfile.BadZipFile:
            return None, "The layer file must be a valid .zip archive containing your shapefile."

        shp_path = None
        for root, _dirs, files in os.walk(tmp_dir):
            for fname in files:
                if fname.lower().endswith(".shp"):
                    shp_path = os.path.join(root, fname)
                    break
            if shp_path:
                break

        if not shp_path:
            return None, "No .shp file was found inside the uploaded zip. Make sure it contains .shp, .shx, and .dbf files."

        base = shp_path[:-4]
        prj_path = base + ".prj"

        try:
            reader = shapefile.Reader(shp_path)
            field_names = [f[0] for f in reader.fields[1:]]  # skip deletion flag
            records = reader.shapeRecords()
        except Exception as e:
            return None, f"Could not read the shapefile: {e}"

        if not records:
            return None, "The shapefile does not contain any geometries."

        transformer = None
        if os.path.exists(prj_path):
            try:
                with open(prj_path, "r") as f:
                    source_crs = pyproj.CRS.from_wkt(f.read())
                if source_crs.to_epsg() != 4326:
                    transformer = pyproj.Transformer.from_crs(source_crs, pyproj.CRS.from_epsg(4326), always_xy=True)
            except Exception:
                transformer = None

        features = []
        for rec in records:
            geom = shape(rec.shape.__geo_interface__)
            if transformer:
                geom = shapely_transform(transformer.transform, geom)
            props = dict(zip(field_names, rec.record))
            features.append({"type": "Feature", "geometry": mapping(geom), "properties": props})

        return {"type": "FeatureCollection", "features": features}, None
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


# ---------------------------------------------------------------------
# Authentication config
# ---------------------------------------------------------------------



SECRET_KEY = os.environ.get("SECRET_KEY", "change-this-secret-key-before-deployment")

# Ardhi University registration number format: 30607/T.2020
REGNO_PATTERN = re.compile(r"^\d{3,7}/[A-Za-z]\.\d{4}$")


def token_required(f):
    """Decorator: protects a route so only logged-in ARU students can access it."""
    @wraps(f)
    def decorated(*args, **kwargs):
        auth_header = request.headers.get("Authorization", "")
        if not auth_header.startswith("Bearer "):
            return jsonify({"error": "Authentication token missing. Please log in."}), 401
        token = auth_header.split(" ", 1)[1]
        try:
            payload = jwt.decode(token, SECRET_KEY, algorithms=["HS256"])
            request.student = payload
        except jwt.ExpiredSignatureError:
            return jsonify({"error": "Session expired. Please log in again."}), 401
        except jwt.InvalidTokenError:
            return jsonify({"error": "Invalid authentication token."}), 401
        return f(*args, **kwargs)
    return decorated


# ---------------------------------------------------------------------
# POST /api/auth/register
# ---------------------------------------------------------------------
@app.route("/api/auth/register", methods=["POST"])
def register():
    data = request.get_json(force=True, silent=True) or {}
    registration_no = (data.get("registration_no") or "").strip()
    full_name = (data.get("full_name") or "").strip()
    email = (data.get("email") or "").strip()
    department = (data.get("department") or "").strip()
    password = data.get("password") or ""

    if not registration_no or not full_name or not password:
        return jsonify({"error": "Registration number, full name, and password are required."}), 400

    if not REGNO_PATTERN.match(registration_no):
        return jsonify({"error": "Registration number must follow the Ardhi University format, e.g. 30607/T.2020"}), 400

    if len(password) < 6:
        return jsonify({"error": "Password must be at least 6 characters."}), 400

    password_hash = generate_password_hash(password)

    conn = get_connection()
    try:
        cur = conn.cursor()
        cur.execute("SELECT student_id FROM students WHERE registration_no = %s", (registration_no,))
        if cur.fetchone():
            return jsonify({"error": "This registration number is already registered."}), 409

        cur.execute("""
            INSERT INTO students (registration_no, full_name, email, department, password_hash)
            VALUES (%s, %s, %s, %s, %s)
        """, (registration_no, full_name, email, department, password_hash))
        conn.commit()
    finally:
        conn.close()

    return jsonify({"message": "Registration successful. You can now log in."}), 201


# ---------------------------------------------------------------------
# POST /api/auth/login
# ---------------------------------------------------------------------
@app.route("/api/auth/login", methods=["POST"])
def login():
    data = request.get_json(force=True, silent=True) or {}
    registration_no = (data.get("registration_no") or "").strip()
    password = data.get("password") or ""

    conn = get_connection()
    try:
        cur = dict_cursor(conn)
        cur.execute("SELECT * FROM students WHERE registration_no = %s", (registration_no,))
        student = cur.fetchone()
    finally:
        conn.close()

    if not student or not check_password_hash(student["password_hash"], password):
        return jsonify({"error": "Invalid registration number or password."}), 401

    token = jwt.encode({
        "student_id": student["student_id"],
        "registration_no": student["registration_no"],
        "full_name": student["full_name"],
        "exp": datetime.datetime.utcnow() + datetime.timedelta(hours=12)
    }, SECRET_KEY, algorithm="HS256")

    return jsonify({
        "token": token,
        "student": {
            "student_id": student["student_id"],
            "registration_no": student["registration_no"],
            "full_name": student["full_name"],
            "department": student["department"]
        }
    })


# ---------------------------------------------------------------------
# Health check
# ---------------------------------------------------------------------
@app.route("/api/health", methods=["GET"])
def health():
    return jsonify({"status": "ok", "message": "Dissertation WebGIS API is running"})


# ---------------------------------------------------------------------
# GET /api/dissertations
# Returns dissertations (joined with their study area) as a GeoJSON
# FeatureCollection for the map. Optional filters:
#   ?q=&department=&year_from=&year_to=
# ---------------------------------------------------------------------
@app.route("/api/dissertations", methods=["GET"])
@token_required
def get_dissertations():
    q = request.args.get("q", "").strip()
    department = request.args.get("department")
    year_from = request.args.get("year_from")
    year_to = request.args.get("year_to")

    sql = """
        SELECT dissertation_id, title, author, publication_year, department,
               area_name, region, district,
               ST_AsGeoJSON(geom) AS geojson
        FROM dissertation_search_view
        WHERE 1=1
    """
    params = []

    if q:
        sql += " AND (title ILIKE %s OR abstract ILIKE %s OR area_name ILIKE %s)"
        like = f"%{q}%"
        params += [like, like, like]

    if department:
        sql += " AND department = %s"
        params.append(department)

    if year_from:
        sql += " AND publication_year >= %s"
        params.append(year_from)

    if year_to:
        sql += " AND publication_year <= %s"
        params.append(year_to)

    conn = get_connection()
    try:
        cur = dict_cursor(conn)
        cur.execute(sql, params)
        rows = cur.fetchall()
    finally:
        conn.close()

    features = []
    for row in rows:
        if not row["geojson"]:
            continue  # skip dissertations without a study area geometry yet
        features.append({
            "type": "Feature",
            "geometry": json.loads(row["geojson"]),
            "properties": {
                "dissertation_id": row["dissertation_id"],
                "title": row["title"],
                "author": row["author"],
                "publication_year": row["publication_year"],
                "department": row["department"],
                "area_name": row["area_name"],
                "region": row["region"],
                "district": row["district"],
            }
        })

    return jsonify({"type": "FeatureCollection", "features": features})


# ---------------------------------------------------------------------
# GET /api/dissertations/<id>
# Full detail: dissertation + study areas + metadata + raw datasets +
# outputs + data lineage + report file + layers
# ---------------------------------------------------------------------
@app.route("/api/dissertations/<int:dissertation_id>", methods=["GET"])
@token_required
def get_dissertation_detail(dissertation_id):
    conn = get_connection()
    try:
        cur = dict_cursor(conn)

        cur.execute("SELECT * FROM dissertations WHERE dissertation_id = %s", (dissertation_id,))
        dissertation = cur.fetchone()
        if not dissertation:
            return jsonify({"error": "Dissertation not found"}), 404

        cur.execute("""
            SELECT study_area_id, area_name, region, district, ST_AsGeoJSON(geom) AS geojson
            FROM study_areas WHERE dissertation_id = %s
        """, (dissertation_id,))
        study_areas = cur.fetchall()
        for sa in study_areas:
            sa["geojson"] = sa["geojson"] and json.loads(sa["geojson"])

        cur.execute("SELECT * FROM metadata WHERE dissertation_id = %s", (dissertation_id,))
        metadata = cur.fetchall()

        cur.execute("SELECT * FROM raw_datasets WHERE dissertation_id = %s", (dissertation_id,))
        raw_datasets = cur.fetchall()

        cur.execute("""
            SELECT output_id, dissertation_id, output_name, output_type, data_type,
                   category, capture_year, file_location, description, creation_date
            FROM outputs WHERE dissertation_id = %s
        """, (dissertation_id,))
        outputs = cur.fetchall()

        # data_lineage links raw_datasets -> outputs, so fetch lineage rows
        # touching any raw dataset or output belonging to this dissertation
        cur.execute("""
            SELECT dl.*
            FROM data_lineage dl
            WHERE dl.source_dataset_id IN (SELECT dataset_id FROM raw_datasets WHERE dissertation_id = %s)
               OR dl.derived_output_id IN (SELECT output_id FROM outputs WHERE dissertation_id = %s)
        """, (dissertation_id, dissertation_id))
        data_lineage = cur.fetchall()

        cur.execute("SELECT * FROM dissertation_reports WHERE dissertation_id = %s", (dissertation_id,))
        reports = cur.fetchall()

        cur.execute("SELECT * FROM layers WHERE dissertation_id = %s", (dissertation_id,))
        layers = cur.fetchall()

    finally:
        conn.close()

    return jsonify({
        "dissertation": dissertation,
        "study_areas": study_areas,
        "metadata": metadata,
        "raw_datasets": raw_datasets,
        "outputs": outputs,
        "data_lineage": data_lineage,
        "reports": reports,
        "layers": layers,
    })


# ---------------------------------------------------------------------
# POST /api/dissertations
# Lets a logged-in student submit a new dissertation: core details,
# a study-area shapefile (zipped), a PDF report, and optional raw
# datasets. All fields are sent as multipart/form-data.
# ---------------------------------------------------------------------
ALLOWED_DATASET_EXTENSIONS = {
    "shp", "shx", "dbf", "prj", "cpg", "geojson", "json",
    "csv", "tif", "tiff", "kml", "gpx", "xlsx", "xls"
}


@app.route("/api/dissertations", methods=["POST"])
@token_required
def create_dissertation():
    form = request.form
    title = (form.get("title") or "").strip()
    abstract = (form.get("abstract") or "").strip()
    publication_year = form.get("publication_year")
    department = (form.get("department") or "").strip()
    area_name = (form.get("area_name") or "").strip()
    region = (form.get("region") or "").strip()
    district = (form.get("district") or "").strip()
    crs = (form.get("crs") or "WGS 1984").strip()
    data_source = (form.get("data_source") or "").strip()
    collection_date = (form.get("collection_date") or "").strip()
    spatial_extent = (form.get("spatial_extent") or "").strip()
    methodology_description = (form.get("methodology_description") or "").strip()
    keywords = (form.get("keywords") or "").strip()
    license_ = (form.get("license") or "").strip()

    if not title or not abstract or not publication_year or not department:
        return jsonify({"error": "Title, abstract, publication year, and department are required."}), 400
    if not area_name or not region or not district:
        return jsonify({"error": "Study area name, region, and district are required."}), 400

    report_file = request.files.get("report_pdf")
    if not report_file or report_file.filename == "":
        return jsonify({"error": "A PDF report file is required."}), 400
    if not report_file.filename.lower().endswith(".pdf"):
        return jsonify({"error": "The report file must be a PDF."}), 400

    study_area_zip = request.files.get("study_area_zip")
    if not study_area_zip or study_area_zip.filename == "":
        return jsonify({"error": "A zipped shapefile of the study area is required."}), 400

    wkt_geom, shp_error = parse_shapefile_zip_to_wkt(study_area_zip)
    if shp_error:
        return jsonify({"error": shp_error}), 400

    raw_dataset_files = [f for f in request.files.getlist("raw_datasets") if f and f.filename]

    student = request.student
    author_name = student["full_name"]
    student_id = student["student_id"]

    conn = get_connection()
    try:
        cur = conn.cursor()

        # 1) dissertations
        cur.execute("""
            INSERT INTO dissertations (title, author, abstract, publication_year, department, uploaded_by)
            VALUES (%s, %s, %s, %s, %s, %s) RETURNING dissertation_id
        """, (title, author_name, abstract, publication_year, department, student_id))
        dissertation_id = cur.fetchone()[0]

        # 2) study_areas (geometry parsed from the shapefile)
        cur.execute("""
            INSERT INTO study_areas (dissertation_id, area_name, region, district, geom)
            VALUES (%s, %s, %s, %s, ST_SetSRID(ST_GeomFromText(%s), 4326))
        """, (dissertation_id, area_name, region, district, wkt_geom))

        # 3) metadata
        cur.execute("""
            INSERT INTO metadata (dissertation_id, crs, srid, data_source, collection_date,
                                   spatial_extent, methodology_description, keywords, license)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
        """, (dissertation_id, crs, 4326, data_source, collection_date,
              spatial_extent, methodology_description, keywords, license_))

        # 4) dissertation_reports — save the PDF (cloud storage if configured, else local disk)
        safe_name = secure_filename(report_file.filename)
        stored_name = f"{uuid.uuid4().hex}_{safe_name}"
        file_bytes = report_file.read()
        file_size_mb = round(len(file_bytes) / (1024 * 1024), 2)

        if storage.STORAGE_ENABLED:
            storage.upload_bytes(f"reports/{stored_name}", file_bytes, content_type="application/pdf")
        else:
            with open(os.path.join(REPORTS_FOLDER, stored_name), "wb") as f_out:
                f_out.write(file_bytes)

        cur.execute("""
            INSERT INTO dissertation_reports (dissertation_id, file_path, file_size_mb)
            VALUES (%s, %s, %s)
        """, (dissertation_id, stored_name, file_size_mb))

        # 5) raw_datasets — save any additional files
        for f in raw_dataset_files:
            ext = f.filename.rsplit(".", 1)[-1].lower() if "." in f.filename else ""
            if ext not in ALLOWED_DATASET_EXTENSIONS:
                continue  # silently skip unsupported file types
            safe_ds_name = secure_filename(f.filename)
            stored_ds_name = f"{uuid.uuid4().hex}_{safe_ds_name}"
            ds_bytes = f.read()

            if storage.STORAGE_ENABLED:
                storage.upload_bytes(f"datasets/{stored_ds_name}", ds_bytes)
            else:
                with open(os.path.join(DATASETS_FOLDER, stored_ds_name), "wb") as f_out:
                    f_out.write(ds_bytes)

            cur.execute("""
                INSERT INTO raw_datasets (dissertation_id, file_name, file_format, storage_path, dataset_status, access_level)
                VALUES (%s, %s, %s, %s, %s, %s)
            """, (dissertation_id, safe_ds_name, ext.upper(), stored_ds_name, "uploaded", "public"))

        conn.commit()
    except Exception as e:
        conn.rollback()
        return jsonify({"error": f"Could not save the dissertation: {e}"}), 500
    finally:
        conn.close()

    return jsonify({"message": "Dissertation submitted successfully.", "dissertation_id": dissertation_id}), 201


# ---------------------------------------------------------------------
# GET /api/dissertations/<id>/report/download
# Streams the dissertation's PDF report to a logged-in student
# ---------------------------------------------------------------------
@app.route("/api/dissertations/<int:dissertation_id>/report/download", methods=["GET"])
@token_required
def download_report(dissertation_id):
    conn = get_connection()
    try:
        cur = dict_cursor(conn)
        cur.execute("""
            SELECT file_path FROM dissertation_reports WHERE dissertation_id = %s
            ORDER BY report_id LIMIT 1
        """, (dissertation_id,))
        row = cur.fetchone()
    finally:
        conn.close()

    if not row:
        return jsonify({"error": "No report file found for this dissertation."}), 404

    # Strip the random prefix so the downloaded filename looks clean
    download_name = row["file_path"].split("_", 1)[-1] if "_" in row["file_path"] else row["file_path"]

    if storage.STORAGE_ENABLED:
        try:
            data = storage.download_bytes(f"reports/{row['file_path']}")
        except Exception:
            return jsonify({"error": "The report file is missing from storage."}), 404
        return send_file(BytesIO(data), as_attachment=True, download_name=download_name, mimetype="application/pdf")

    full_path = os.path.join(REPORTS_FOLDER, row["file_path"])
    if not os.path.exists(full_path):
        return jsonify({"error": "The report file is missing from the server."}), 404
    return send_file(full_path, as_attachment=True, download_name=download_name)


# ---------------------------------------------------------------------
# GET /api/dissertations/<id>/datasets/<dataset_id>/download
# Streams a specific raw dataset file to a logged-in student
# ---------------------------------------------------------------------
@app.route("/api/dissertations/<int:dissertation_id>/datasets/<int:dataset_id>/download", methods=["GET"])
@token_required
def download_dataset(dissertation_id, dataset_id):
    conn = get_connection()
    try:
        cur = dict_cursor(conn)
        cur.execute("""
            SELECT storage_path, file_name FROM raw_datasets
            WHERE dissertation_id = %s AND dataset_id = %s
        """, (dissertation_id, dataset_id))
        row = cur.fetchone()
    finally:
        conn.close()

    if not row:
        return jsonify({"error": "Dataset not found."}), 404

    if storage.STORAGE_ENABLED:
        try:
            data = storage.download_bytes(f"datasets/{row['storage_path']}")
        except Exception:
            return jsonify({"error": "The dataset file is missing from storage."}), 404
        return send_file(BytesIO(data), as_attachment=True, download_name=row["file_name"])

    full_path = os.path.join(DATASETS_FOLDER, row["storage_path"])
    if not os.path.exists(full_path):
        return jsonify({"error": "The dataset file is missing from the server."}), 404
    return send_file(full_path, as_attachment=True, download_name=row["file_name"])


# ---------------------------------------------------------------------
# GET /api/my-dissertations
# Returns dissertations uploaded by the currently logged-in student
# (used to check ownership before allowing a new output layer to be added)
# ---------------------------------------------------------------------
@app.route("/api/my-dissertations", methods=["GET"])
@token_required
def get_my_dissertations():
    conn = get_connection()
    try:
        cur = dict_cursor(conn)
        cur.execute("""
            SELECT dissertation_id, title, publication_year
            FROM dissertations WHERE uploaded_by = %s ORDER BY dissertation_id DESC
        """, (request.student["student_id"],))
        rows = cur.fetchall()
    finally:
        conn.close()
    return jsonify(rows)


# ---------------------------------------------------------------------
# POST /api/dissertations/<id>/outputs
# Adds a new output layer (raster GeoTIFF or vector shapefile) to an
# existing dissertation. Only the student who uploaded the dissertation
# may add layers to it.
# ---------------------------------------------------------------------
ALLOWED_RASTER_EXTENSIONS = {"tif", "tiff"}


@app.route("/api/dissertations/<int:dissertation_id>/outputs", methods=["POST"])
@token_required
def add_output_layer(dissertation_id):
    conn = get_connection()
    try:
        cur = dict_cursor(conn)
        cur.execute("SELECT uploaded_by FROM dissertations WHERE dissertation_id = %s", (dissertation_id,))
        row = cur.fetchone()
        if not row:
            return jsonify({"error": "Dissertation not found."}), 404
        if row["uploaded_by"] != request.student["student_id"]:
            return jsonify({"error": "Only the student who submitted this dissertation can add output layers to it."}), 403
    finally:
        conn.close()

    form = request.form
    output_name = (form.get("output_name") or "").strip()
    category = (form.get("category") or "").strip()
    data_type = (form.get("data_type") or "").strip().lower()
    capture_year = form.get("capture_year") or None
    description = (form.get("description") or "").strip()

    if not output_name or not category or data_type not in ("raster", "vector"):
        return jsonify({"error": "Output name, category, and a valid data type (raster or vector) are required."}), 400

    file_location = None
    geojson_text = None

    if data_type == "raster":
        raster_file = request.files.get("file")
        if not raster_file or raster_file.filename == "":
            return jsonify({"error": "A GeoTIFF (.tif) file is required for a raster layer."}), 400
        ext = raster_file.filename.rsplit(".", 1)[-1].lower() if "." in raster_file.filename else ""
        if ext not in ALLOWED_RASTER_EXTENSIONS:
            return jsonify({"error": "Raster layers must be a .tif or .tiff file."}), 400
        safe_name = secure_filename(raster_file.filename)
        stored_name = f"{uuid.uuid4().hex}_{safe_name}"

        if storage.STORAGE_ENABLED:
            storage.upload_bytes(f"outputs/{stored_name}", raster_file.read(), content_type="image/tiff")
        else:
            raster_file.save(os.path.join(OUTPUTS_FOLDER, stored_name))

        file_location = stored_name

    else:  # vector
        zip_file = request.files.get("file")
        if not zip_file or zip_file.filename == "":
            return jsonify({"error": "A zipped shapefile is required for a vector layer."}), 400
        geojson_dict, err = parse_shapefile_zip_to_geojson(zip_file)
        if err:
            return jsonify({"error": err}), 400
        geojson_text = json.dumps(geojson_dict)

    conn = get_connection()
    try:
        cur = conn.cursor()
        cur.execute("""
            INSERT INTO outputs (dissertation_id, output_name, output_type, data_type,
                                  category, capture_year, file_location, geojson_data, description)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s) RETURNING output_id
        """, (dissertation_id, output_name, category, data_type, category,
              capture_year, file_location, geojson_text, description))
        output_id = cur.fetchone()[0]
        conn.commit()
    except Exception as e:
        conn.rollback()
        return jsonify({"error": f"Could not save the output layer: {e}"}), 500
    finally:
        conn.close()

    return jsonify({"message": "Output layer added successfully.", "output_id": output_id}), 201


# ---------------------------------------------------------------------
# GET /api/outputs/<id>/geojson
# Returns the parsed vector geometry + attributes for a vector output layer
# ---------------------------------------------------------------------
@app.route("/api/outputs/<int:output_id>/geojson", methods=["GET"])
@token_required
def get_output_geojson(output_id):
    conn = get_connection()
    try:
        cur = dict_cursor(conn)
        cur.execute("SELECT geojson_data, data_type FROM outputs WHERE output_id = %s", (output_id,))
        row = cur.fetchone()
    finally:
        conn.close()

    if not row or row["data_type"] != "vector" or not row["geojson_data"]:
        return jsonify({"error": "No vector data found for this output."}), 404

    return jsonify(json.loads(row["geojson_data"]))


# ---------------------------------------------------------------------
# GET /api/outputs/<id>/raster
# Streams the raw GeoTIFF file for a raster output layer (rendered
# client-side in the browser with georaster-layer-for-leaflet)
# ---------------------------------------------------------------------
@app.route("/api/outputs/<int:output_id>/raster", methods=["GET"])
@token_required
def get_output_raster(output_id):
    conn = get_connection()
    try:
        cur = dict_cursor(conn)
        cur.execute("SELECT file_location, data_type FROM outputs WHERE output_id = %s", (output_id,))
        row = cur.fetchone()
    finally:
        conn.close()

    if not row or row["data_type"] != "raster" or not row["file_location"]:
        return jsonify({"error": "No raster file found for this output."}), 404

    if storage.STORAGE_ENABLED:
        try:
            data = storage.download_bytes(f"outputs/{row['file_location']}")
        except Exception:
            return jsonify({"error": "The raster file is missing from storage."}), 404
        return send_file(BytesIO(data), mimetype="image/tiff")

    full_path = os.path.join(OUTPUTS_FOLDER, row["file_location"])
    if not os.path.exists(full_path):
        return jsonify({"error": "The raster file is missing from the server."}), 404

    return send_file(full_path, mimetype="image/tiff")


# ---------------------------------------------------------------------
# GET /api/departments
# Distinct department names, used to populate the filter dropdown
# ---------------------------------------------------------------------
@app.route("/api/departments", methods=["GET"])
@token_required
def get_departments():
    conn = get_connection()
    try:
        cur = dict_cursor(conn)
        cur.execute("SELECT DISTINCT department FROM dissertations ORDER BY department")
        rows = cur.fetchall()
    finally:
        conn.close()
    return jsonify([r["department"] for r in rows])


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    debug_mode = os.environ.get("FLASK_DEBUG", "true").lower() == "true"
    app.run(debug=debug_mode, host="0.0.0.0", port=port)
