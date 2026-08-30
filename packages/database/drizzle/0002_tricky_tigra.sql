CREATE TABLE `action_attempts` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`idempotency_key` text NOT NULL,
	`player_text` text NOT NULL,
	`expected_revision` integer NOT NULL,
	`status` text NOT NULL,
	`stage_label` text NOT NULL,
	`turn_id` text,
	`error_code` text,
	`error_detail` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`turn_id`) REFERENCES `turns`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `action_attempts_session_idempotency` ON `action_attempts` (`session_id`,`idempotency_key`);--> statement-breakpoint
CREATE INDEX `action_attempts_session_status` ON `action_attempts` (`session_id`,`status`);--> statement-breakpoint
CREATE TABLE `campaigns` (
	`id` text PRIMARY KEY NOT NULL,
	`revision_id` text NOT NULL,
	`campaign_id` text NOT NULL,
	`title` text NOT NULL,
	`manifest_json` text NOT NULL,
	FOREIGN KEY (`revision_id`) REFERENCES `world_revisions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `campaigns_revision_campaign` ON `campaigns` (`revision_id`,`campaign_id`);--> statement-breakpoint
CREATE TABLE `model_call_records` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`attempt_id` text,
	`turn_id` text,
	`role` text NOT NULL,
	`model` text NOT NULL,
	`duration_ms` integer NOT NULL,
	`prompt_tokens` integer,
	`completion_tokens` integer,
	`status` text NOT NULL,
	`error_code` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`attempt_id`) REFERENCES `action_attempts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`turn_id`) REFERENCES `turns`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `model_call_records_session` ON `model_call_records` (`session_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `model_endpoint_consents` (
	`profile_id` text PRIMARY KEY NOT NULL,
	`endpoint_fingerprint` text NOT NULL,
	`endpoint_origins_json` text NOT NULL,
	`consented_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `narrative_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`turn_id` text NOT NULL,
	`version` integer NOT NULL,
	`narration` text NOT NULL,
	`context_manifest_json` text NOT NULL,
	`selected` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`turn_id`) REFERENCES `turns`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `narrative_versions_turn_version` ON `narrative_versions` (`turn_id`,`version`);--> statement-breakpoint
CREATE TABLE `post_turn_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`turn_id` text NOT NULL,
	`kind` text NOT NULL,
	`status` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`last_error_code` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`turn_id`) REFERENCES `turns`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `post_turn_jobs_turn_kind` ON `post_turn_jobs` (`turn_id`,`kind`);--> statement-breakpoint
CREATE TABLE `revision_lore_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`revision_id` text NOT NULL,
	`lore_id` text NOT NULL,
	`type` text NOT NULL,
	`title` text NOT NULL,
	`metadata_json` text NOT NULL,
	`content` text NOT NULL,
	`source_path` text NOT NULL,
	FOREIGN KEY (`revision_id`) REFERENCES `world_revisions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `revision_lore_revision_lore` ON `revision_lore_entries` (`revision_id`,`lore_id`);--> statement-breakpoint
CREATE TABLE `session_profile_changes` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`previous_profile_id` text,
	`next_profile_id` text NOT NULL,
	`changed_at` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `session_profile_changes_session` ON `session_profile_changes` (`session_id`,`changed_at`);--> statement-breakpoint
CREATE TABLE `world_revisions` (
	`id` text PRIMARY KEY NOT NULL,
	`world_id` text NOT NULL,
	`version` text NOT NULL,
	`checksum` text NOT NULL,
	`manifest_json` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`world_id`) REFERENCES `world_packages`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `world_revisions_world_version` ON `world_revisions` (`world_id`,`version`);--> statement-breakpoint
ALTER TABLE `game_sessions` ADD `world_revision_id` text REFERENCES world_revisions(id);--> statement-breakpoint
ALTER TABLE `game_sessions` ADD `campaign_id` text;--> statement-breakpoint
ALTER TABLE `game_sessions` ADD `model_profile_id` text;