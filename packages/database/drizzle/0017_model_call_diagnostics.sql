ALTER TABLE model_call_records ADD COLUMN provider TEXT;
--> statement-breakpoint
ALTER TABLE model_call_records ADD COLUMN endpoint TEXT;
--> statement-breakpoint
ALTER TABLE model_call_records ADD COLUMN status_code INTEGER;
--> statement-breakpoint
ALTER TABLE model_call_records ADD COLUMN upstream_type TEXT;
--> statement-breakpoint
ALTER TABLE model_call_records ADD COLUMN upstream_code TEXT;
--> statement-breakpoint
ALTER TABLE model_call_records ADD COLUMN upstream_message TEXT;
--> statement-breakpoint
ALTER TABLE model_call_records ADD COLUMN request_id TEXT;
--> statement-breakpoint
ALTER TABLE model_call_records ADD COLUMN retry_after_ms INTEGER;
--> statement-breakpoint
ALTER TABLE model_call_records ADD COLUMN input_token_estimate INTEGER;
--> statement-breakpoint
ALTER TABLE model_call_records ADD COLUMN output_token_limit INTEGER;
--> statement-breakpoint
ALTER TABLE model_call_records ADD COLUMN context_window INTEGER;
--> statement-breakpoint
ALTER TABLE model_call_records ADD COLUMN context_trimmed_entries_json TEXT;
