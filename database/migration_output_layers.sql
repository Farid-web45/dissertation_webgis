-- =====================================================================
-- Migration: Output Layers (raster & vector) for map visualization
-- Run this ONCE on an existing database that already has data you
-- want to keep (it does NOT drop or reset anything).
--
-- Usage: open a Query Tool on your dissertation_gis database and run
-- this whole file.
-- =====================================================================

ALTER TABLE outputs ADD COLUMN IF NOT EXISTS data_type VARCHAR(20) NOT NULL DEFAULT 'raster';
ALTER TABLE outputs ADD COLUMN IF NOT EXISTS category VARCHAR(100);
ALTER TABLE outputs ADD COLUMN IF NOT EXISTS capture_year INTEGER;
ALTER TABLE outputs ADD COLUMN IF NOT EXISTS geojson_data TEXT;

-- file_location existed before but was NOT NULL; outputs added without
-- a file yet (rare) should still be allowed, so relax that constraint.
ALTER TABLE outputs ALTER COLUMN file_location DROP NOT NULL;

CREATE INDEX IF NOT EXISTS idx_outputs_category ON outputs (category);
