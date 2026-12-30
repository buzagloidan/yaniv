-- Room codes are only 4 digits (9,000 total), so they must be recycled.
-- last_activity_at records the last lobby/game write for a table; tables that
-- are finished, cancelled, or abandoned give up their code (renamed to '#<id>')
-- when a new table is created. See createTable() in src/db/queries.ts.
ALTER TABLE tables ADD COLUMN last_activity_at INTEGER;

UPDATE tables
SET last_activity_at = MAX(created_at, COALESCE(started_at, 0), COALESCE(finished_at, 0));

-- Only tables that still hold a real room code are indexed, so the cleanup
-- scan stays small no matter how much history accumulates.
CREATE INDEX IF NOT EXISTS idx_tables_live_codes
  ON tables(last_activity_at) WHERE room_code NOT LIKE '#%';
