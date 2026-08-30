CREATE TABLE `session_checkpoints` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`sequence` integer NOT NULL,
	`turn_id` text,
	`schema_version` integer DEFAULT 1 NOT NULL,
	`snapshot_json` text NOT NULL,
	`checksum` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` text NOT NULL,
	`sealed_at` text,
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `session_checkpoints_sequence` ON `session_checkpoints` (`session_id`,`sequence`);--> statement-breakpoint
CREATE TABLE `session_timeline_operations` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`idempotency_key` text NOT NULL,
	`kind` text NOT NULL,
	`from_sequence` integer NOT NULL,
	`to_sequence` integer NOT NULL,
	`target_session_id` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `session_timeline_operations_idempotency` ON `session_timeline_operations` (`session_id`,`idempotency_key`);--> statement-breakpoint
ALTER TABLE `game_sessions` ADD `timeline_generation` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `game_sessions` ADD `undo_floor_sequence` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `game_sessions` ADD `parent_session_id` text;--> statement-breakpoint
ALTER TABLE `game_sessions` ADD `branch_from_sequence` integer;--> statement-breakpoint
ALTER TABLE `game_sessions` ADD `branch_anchor_type` text;--> statement-breakpoint
ALTER TABLE `game_sessions` ADD `branch_anchor_id` text;