ALTER TABLE game_sessions ADD COLUMN todo_tracking_epoch TEXT NOT NULL DEFAULT 'legacy';
--> statement-breakpoint
ALTER TABLE game_sessions ADD COLUMN todo_baseline_turn_id TEXT;
--> statement-breakpoint
ALTER TABLE open_threads ADD COLUMN tracking_epoch TEXT NOT NULL DEFAULT 'legacy';
--> statement-breakpoint
DROP INDEX IF EXISTS open_threads_session_dedupe;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS open_threads_session_dedupe_epoch
  ON open_threads(session_id, dedupe_key, tracking_epoch);
--> statement-breakpoint
UPDATE game_sessions
SET todo_tracking_epoch = lower(hex(randomblob(16))),
    todo_baseline_turn_id = (
      SELECT id FROM turns t
      WHERE t.session_id = game_sessions.id
      ORDER BY t.sequence DESC LIMIT 1
    );
--> statement-breakpoint
DELETE FROM memory_links WHERE source_type = 'thread' OR target_type = 'thread';
--> statement-breakpoint
DELETE FROM open_threads;
--> statement-breakpoint
DELETE FROM player_notifications
WHERE type IN ('todo_created','todo_updated','todo_resolved','todo_cancelled');
--> statement-breakpoint
DELETE FROM post_turn_jobs;
--> statement-breakpoint
DROP TABLE IF EXISTS todo_rebuild_jobs;
--> statement-breakpoint
DELETE FROM session_checkpoints;
