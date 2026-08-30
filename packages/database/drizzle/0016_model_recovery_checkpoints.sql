ALTER TABLE model_call_records ADD COLUMN checkpoint_node_id TEXT;
--> statement-breakpoint
ALTER TABLE model_call_records ADD COLUMN retry_ordinal INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE model_call_records ADD COLUMN model_source TEXT NOT NULL DEFAULT 'primary';
--> statement-breakpoint
ALTER TABLE model_call_records ADD COLUMN input_hash TEXT;
--> statement-breakpoint
ALTER TABLE model_call_records ADD COLUMN output_hash TEXT;
--> statement-breakpoint
ALTER TABLE model_call_records ADD COLUMN failure_class TEXT;
--> statement-breakpoint
ALTER TABLE post_turn_jobs ADD COLUMN role TEXT;
--> statement-breakpoint
ALTER TABLE post_turn_jobs ADD COLUMN primary_model TEXT;
--> statement-breakpoint
ALTER TABLE post_turn_jobs ADD COLUMN fallback_model TEXT;
--> statement-breakpoint
ALTER TABLE post_turn_jobs ADD COLUMN model_source TEXT;
--> statement-breakpoint
ALTER TABLE post_turn_jobs ADD COLUMN failure_class TEXT;
--> statement-breakpoint
ALTER TABLE post_turn_jobs ADD COLUMN last_error_detail TEXT;
--> statement-breakpoint
ALTER TABLE post_turn_jobs ADD COLUMN dependency_job_id TEXT;
--> statement-breakpoint
ALTER TABLE post_turn_jobs ADD COLUMN next_retry_at TEXT;
--> statement-breakpoint
CREATE TABLE attempt_stage_checkpoints (
  id TEXT PRIMARY KEY NOT NULL,
  session_id TEXT NOT NULL REFERENCES game_sessions(id) ON DELETE CASCADE,
  attempt_id TEXT NOT NULL REFERENCES action_attempts(id) ON DELETE CASCADE,
  node_id TEXT NOT NULL,
  stage TEXT NOT NULL,
  role TEXT,
  status TEXT NOT NULL,
  input_hash TEXT NOT NULL,
  context_hash TEXT NOT NULL,
  upstream_hash TEXT NOT NULL,
  state_revision INTEGER NOT NULL,
  timeline_generation INTEGER NOT NULL,
  schema_version TEXT NOT NULL,
  artifact_json TEXT NOT NULL,
  artifact_hash TEXT NOT NULL,
  model_config_snapshot_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  invalidated_at TEXT
);
--> statement-breakpoint
CREATE UNIQUE INDEX attempt_stage_checkpoints_node
  ON attempt_stage_checkpoints(attempt_id, node_id, input_hash);
--> statement-breakpoint
CREATE INDEX attempt_stage_checkpoints_attempt
  ON attempt_stage_checkpoints(session_id, attempt_id, status);
--> statement-breakpoint
CREATE TABLE attempt_failures (
  id TEXT PRIMARY KEY NOT NULL,
  session_id TEXT NOT NULL REFERENCES game_sessions(id) ON DELETE CASCADE,
  attempt_id TEXT NOT NULL REFERENCES action_attempts(id) ON DELETE CASCADE,
  checkpoint_node_id TEXT,
  failed_role TEXT,
  failed_stage TEXT,
  failure_class TEXT NOT NULL,
  error_code TEXT NOT NULL,
  error_detail TEXT NOT NULL,
  retryable_at_checkpoint INTEGER NOT NULL,
  reusable_checkpoint_count INTEGER NOT NULL DEFAULT 0,
  retry_ordinal INTEGER NOT NULL DEFAULT 0,
  resolved_at TEXT,
  created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX attempt_failures_attempt
  ON attempt_failures(session_id, attempt_id, created_at);
