ALTER TABLE post_turn_jobs ADD COLUMN kind_new TEXT;
--> statement-breakpoint
UPDATE post_turn_jobs SET kind_new = kind;
--> statement-breakpoint
CREATE TABLE post_turn_jobs_new (
  id TEXT PRIMARY KEY NOT NULL,
  session_id TEXT NOT NULL REFERENCES game_sessions(id) ON DELETE CASCADE,
  turn_id TEXT NOT NULL REFERENCES turns(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('memory_extraction','memory_compression','todo_resolution')),
  status TEXT NOT NULL CHECK (status IN ('pending','running','completed','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error_code TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
--> statement-breakpoint
INSERT INTO post_turn_jobs_new (id,session_id,turn_id,kind,status,attempts,last_error_code,created_at,updated_at)
SELECT id,session_id,turn_id,COALESCE(kind_new,kind),status,attempts,last_error_code,created_at,updated_at FROM post_turn_jobs;
--> statement-breakpoint
DROP TABLE post_turn_jobs;
--> statement-breakpoint
ALTER TABLE post_turn_jobs_new RENAME TO post_turn_jobs;
--> statement-breakpoint
CREATE UNIQUE INDEX post_turn_jobs_turn_kind ON post_turn_jobs(turn_id, kind);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS todo_rebuild_jobs (
  session_id TEXT PRIMARY KEY NOT NULL REFERENCES game_sessions(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('pending','running','completed','failed')) DEFAULT 'pending',
  cursor_sequence INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
--> statement-breakpoint
DELETE FROM memory_links WHERE source_type = 'thread' OR target_type = 'thread';
--> statement-breakpoint
DELETE FROM open_threads;
