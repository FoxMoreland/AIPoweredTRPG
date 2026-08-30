ALTER TABLE action_attempts ADD COLUMN execution_started_at TEXT;
--> statement-breakpoint
ALTER TABLE action_attempts ADD COLUMN execution_deadline_at TEXT;
--> statement-breakpoint
ALTER TABLE action_attempts ADD COLUMN active_node_id TEXT;
--> statement-breakpoint
ALTER TABLE action_attempts ADD COLUMN active_role TEXT;
--> statement-breakpoint
ALTER TABLE action_attempts ADD COLUMN active_call_started_at TEXT;
