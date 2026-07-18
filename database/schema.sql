-- =====================================================================
-- Dissertation Geodatabase Schema (v2 — matches student ER diagram)
-- Web-Based Geospatial Framework for Integrating Research Metadata
-- and Visualizing Dissertation Outputs | Ardhi University
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS postgis;

-- ---------------------------------------------------------------------
-- students (for login/registration — Ardhi University users only)
-- ---------------------------------------------------------------------
CREATE TABLE students (
    student_id      SERIAL PRIMARY KEY,
    registration_no VARCHAR(50) NOT NULL UNIQUE,   -- format: 30607/T.2020
    full_name       VARCHAR(150) NOT NULL,
    email           VARCHAR(150),
    department      VARCHAR(150),
    password_hash   VARCHAR(255) NOT NULL,
    created_at      TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_students_regno ON students (registration_no);

-- ---------------------------------------------------------------------
-- dissertations (core table)
-- ---------------------------------------------------------------------
CREATE TABLE dissertations (
    dissertation_id   SERIAL PRIMARY KEY,
    title             VARCHAR(400) NOT NULL,
    author            VARCHAR(150) NOT NULL,
    abstract          TEXT NOT NULL,
    publication_year  INTEGER NOT NULL,
    department        VARCHAR(150) NOT NULL,
    uploaded_by       INTEGER REFERENCES students(student_id) ON DELETE SET NULL,
    upload_date       TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_dissertations_year ON dissertations (publication_year);
CREATE INDEX idx_dissertations_department ON dissertations (department);

-- ---------------------------------------------------------------------
-- study_areas
-- NOTE: your original diagram didn't include a geometry column here.
-- I added `geom` because the map (objective iii) needs a real spatial
-- footprint to plot each dissertation's study area. Everything else
-- matches your diagram exactly.
-- ---------------------------------------------------------------------
CREATE TABLE study_areas (
    study_area_id   SERIAL PRIMARY KEY,
    dissertation_id INTEGER NOT NULL REFERENCES dissertations(dissertation_id) ON DELETE CASCADE,
    area_name       VARCHAR(200) NOT NULL,
    region          VARCHAR(150) NOT NULL,
    district        VARCHAR(150) NOT NULL,
    geom            geometry(Geometry, 4326) NOT NULL   -- ADDED for mapping
);

CREATE INDEX idx_study_areas_geom ON study_areas USING GIST (geom);
CREATE INDEX idx_study_areas_dissertation ON study_areas (dissertation_id);

-- ---------------------------------------------------------------------
-- metadata
-- ---------------------------------------------------------------------
CREATE TABLE metadata (
    metadata_id              SERIAL PRIMARY KEY,
    dissertation_id          INTEGER NOT NULL REFERENCES dissertations(dissertation_id) ON DELETE CASCADE,
    crs                      VARCHAR(100) NOT NULL,
    srid                     INTEGER,
    data_source              VARCHAR(200) NOT NULL,
    collection_date          VARCHAR(100) NOT NULL,
    spatial_extent           VARCHAR(200),
    methodology_description  TEXT,
    keywords                 VARCHAR(300),
    license                  VARCHAR(150)
);

CREATE INDEX idx_metadata_dissertation ON metadata (dissertation_id);

-- ---------------------------------------------------------------------
-- raw_datasets
-- ---------------------------------------------------------------------
CREATE TABLE raw_datasets (
    dataset_id      SERIAL PRIMARY KEY,
    dissertation_id INTEGER NOT NULL REFERENCES dissertations(dissertation_id) ON DELETE CASCADE,
    file_name       VARCHAR(200) NOT NULL,
    file_format     VARCHAR(50) NOT NULL,
    storage_path    VARCHAR(400) NOT NULL,
    dataset_status  VARCHAR(50),
    access_level    VARCHAR(50)
);

CREATE INDEX idx_raw_datasets_dissertation ON raw_datasets (dissertation_id);

-- ---------------------------------------------------------------------
-- outputs
-- ---------------------------------------------------------------------
CREATE TABLE outputs (
    output_id       SERIAL PRIMARY KEY,
    dissertation_id INTEGER NOT NULL REFERENCES dissertations(dissertation_id) ON DELETE CASCADE,
    output_name     VARCHAR(200) NOT NULL,
    output_type     VARCHAR(100) NOT NULL,
    data_type       VARCHAR(20) NOT NULL DEFAULT 'raster',  -- 'raster' or 'vector'
    category        VARCHAR(100),                            -- e.g. NDVI, LULC, DEM, Slope
    capture_year    INTEGER,                                 -- year the output represents (for change comparison)
    file_location   VARCHAR(400),                             -- stored raster filename (GeoTIFF) or source vector zip
    geojson_data    TEXT,                                     -- parsed vector geometry + attributes (GeoJSON FeatureCollection)
    description     TEXT,
    creation_date   TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_outputs_category ON outputs (category);

CREATE INDEX idx_outputs_dissertation ON outputs (dissertation_id);

-- ---------------------------------------------------------------------
-- data_lineage (tracks raw_dataset -> output processing history)
-- ---------------------------------------------------------------------
CREATE TABLE data_lineage (
    lineage_id          SERIAL PRIMARY KEY,
    source_dataset_id   INTEGER NOT NULL REFERENCES raw_datasets(dataset_id) ON DELETE CASCADE,
    derived_output_id   INTEGER NOT NULL REFERENCES outputs(output_id) ON DELETE CASCADE,
    process_description TEXT NOT NULL,
    software_used       VARCHAR(150) NOT NULL,
    processing_date     TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_lineage_source ON data_lineage (source_dataset_id);
CREATE INDEX idx_lineage_output ON data_lineage (derived_output_id);

-- ---------------------------------------------------------------------
-- dissertation_reports (the actual PDF report file)
-- ---------------------------------------------------------------------
CREATE TABLE dissertation_reports (
    report_id       SERIAL PRIMARY KEY,
    dissertation_id INTEGER NOT NULL REFERENCES dissertations(dissertation_id) ON DELETE CASCADE,
    file_path       VARCHAR(400) NOT NULL,
    file_size_mb    FLOAT
);

CREATE INDEX idx_reports_dissertation ON dissertation_reports (dissertation_id);

-- ---------------------------------------------------------------------
-- layers (catalog of GIS layers per dissertation, for GeoServer-style
-- publishing — describes WHERE each layer's geometry actually lives)
-- ---------------------------------------------------------------------
CREATE TABLE layers (
    layer_id        SERIAL PRIMARY KEY,
    dissertation_id INTEGER NOT NULL REFERENCES dissertations(dissertation_id) ON DELETE CASCADE,
    layer_name      VARCHAR(150) NOT NULL,
    geometry_type   VARCHAR(50) NOT NULL,      -- Point / LineString / Polygon
    geom_table_name VARCHAR(150) NOT NULL,     -- name of the table holding the actual geometry
    style_sld       TEXT,                      -- optional SLD styling XML
    is_visible      BOOLEAN DEFAULT TRUE
);

CREATE INDEX idx_layers_dissertation ON layers (dissertation_id);

-- ---------------------------------------------------------------------
-- Convenience view used by the search/retrieval API (objective iii)
-- One row per study area (a dissertation can have more than one)
-- ---------------------------------------------------------------------
CREATE VIEW dissertation_search_view AS
SELECT
    d.dissertation_id,
    d.title,
    d.author,
    d.publication_year,
    d.department,
    d.abstract,
    sa.study_area_id,
    sa.area_name,
    sa.region,
    sa.district,
    sa.geom
FROM dissertations d
LEFT JOIN study_areas sa ON d.dissertation_id = sa.dissertation_id;
