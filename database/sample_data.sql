-- Sample data for testing — matches schema v2
-- Run after schema.sql:  psql -d dissertation_gis -f sample_data.sql

-- ---------------------------------------------------------------------
-- Dissertations
-- ---------------------------------------------------------------------
INSERT INTO dissertations (title, author, abstract, publication_year, department) VALUES
(
  'Web-Based Geospatial Framework for Integrating Research Metadata and Visualizing Dissertation Outputs',
  'Jane Mwakalinga',
  'This study designs and implements a web-GIS based geodatabase to centralize dissertation reports and their spatial/non-spatial research metadata.',
  2026,
  'Geospatial Sciences and Technology'
),
(
  'Land Use Change Analysis Using Remote Sensing in Kinondoni District',
  'Peter Komba',
  'An assessment of land use/land cover change over a 15-year period using Landsat imagery and GIS-based change detection.',
  2025,
  'Geospatial Sciences and Technology'
),
(
  'Valuation of Peri-Urban Land Parcels for Compensation Purposes',
  'Grace Ndosi',
  'A study on fair market valuation methods applied to peri-urban land acquisitions for infrastructure compensation.',
  2025,
  'Land Management and Valuation'
);

-- ---------------------------------------------------------------------
-- Study areas (needed to plot on the map)
-- ---------------------------------------------------------------------
INSERT INTO study_areas (dissertation_id, area_name, region, district, geom) VALUES
(1, 'Ardhi University Campus', 'Dar es Salaam', 'Kinondoni',
   ST_SetSRID(ST_MakePoint(39.2083, -6.7735), 4326)),
(2, 'Kinondoni District', 'Dar es Salaam', 'Kinondoni',
   ST_SetSRID(ST_MakePoint(39.2543, -6.7690), 4326)),
(3, 'Peri-Urban Land Parcels', 'Dar es Salaam', 'Ubungo',
   ST_SetSRID(ST_MakePoint(39.1950, -6.8100), 4326));

-- ---------------------------------------------------------------------
-- Metadata
-- ---------------------------------------------------------------------
INSERT INTO metadata (dissertation_id, crs, srid, data_source, collection_date, spatial_extent, methodology_description, keywords, license) VALUES
(1, 'WGS 1984', 4326, 'Field survey + Ardhi University records', 'Jan 2026 - Apr 2026',
   'Dar es Salaam Region', 'System Development Life Cycle (SDLC) - Waterfall model',
   'WebGIS, PostGIS, GeoServer, metadata, dissertation archive', 'CC BY 4.0'),
(2, 'WGS 1984', 4326, 'Landsat 8 OLI/TIRS', '2010 - 2025',
   'Kinondoni District', 'Supervised classification and post-classification change detection',
   'remote sensing, land use change, Landsat, Kinondoni', 'CC BY-NC 4.0'),
(3, 'WGS 1984', 4326, 'Ardhi land registry + field valuation survey', '2024 - 2025',
   'Ubungo District', 'Comparative sales approach and income approach valuation',
   'land valuation, compensation, peri-urban, GIS', 'All rights reserved');

-- ---------------------------------------------------------------------
-- Raw datasets
-- ---------------------------------------------------------------------
INSERT INTO raw_datasets (dissertation_id, file_name, file_format, storage_path, dataset_status, access_level) VALUES
(1, 'aru_boundary.shp', 'Shapefile', '/datasets/aru_boundary.shp', 'processed', 'public'),
(2, 'kinondoni_landsat_2010.tif', 'GeoTIFF', '/datasets/kinondoni_landsat_2010.tif', 'raw', 'restricted'),
(2, 'kinondoni_landsat_2025.tif', 'GeoTIFF', '/datasets/kinondoni_landsat_2025.tif', 'raw', 'restricted'),
(3, 'parcels_periurban.geojson', 'GeoJSON', '/datasets/parcels_periurban.geojson', 'processed', 'public');

-- ---------------------------------------------------------------------
-- Outputs (derived from raw datasets)
-- ---------------------------------------------------------------------
INSERT INTO outputs (dissertation_id, output_name, output_type, file_location, description) VALUES
(1, 'System ER Diagram', 'Diagram', '/outputs/er_diagram.png', 'Entity-relationship diagram of the geodatabase'),
(2, 'LULC Change Map 2010-2025', 'Map', '/outputs/kinondoni_change_map.png', 'Land use/land cover change map derived from classified Landsat imagery'),
(3, 'Valuation Summary Report', 'Report', '/outputs/valuation_summary.pdf', 'Summary of parcel valuations for compensation');

-- ---------------------------------------------------------------------
-- Data lineage (source raw dataset -> derived output)
-- ---------------------------------------------------------------------
INSERT INTO data_lineage (source_dataset_id, derived_output_id, process_description, software_used) VALUES
(2, 2, 'Supervised classification (2010 image) then post-classification comparison against 2025 classification', 'QGIS, ArcGIS'),
(4, 3, 'Spatial join of parcel boundaries with valuation attribute table', 'QGIS, Excel');

-- ---------------------------------------------------------------------
-- Dissertation reports (the actual PDF)
-- ---------------------------------------------------------------------
INSERT INTO dissertation_reports (dissertation_id, file_path, file_size_mb) VALUES
(1, '/documents/mwakalinga_2026.pdf', 4.2),
(2, '/documents/komba_2025.pdf', 6.8),
(3, '/documents/ndosi_2025.pdf', 3.5);

-- ---------------------------------------------------------------------
-- Layers (GIS layer catalog per dissertation)
-- ---------------------------------------------------------------------
INSERT INTO layers (dissertation_id, layer_name, geometry_type, geom_table_name, is_visible) VALUES
(1, 'ARU Campus Boundary', 'Polygon', 'study_areas', true),
(2, 'Kinondoni LULC 2025', 'Raster', 'raw_datasets', true),
(3, 'Peri-Urban Parcels', 'Polygon', 'raw_datasets', true);
