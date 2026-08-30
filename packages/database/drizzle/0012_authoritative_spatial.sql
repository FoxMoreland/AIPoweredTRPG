CREATE TABLE `session_location_profiles` (
  `id` text PRIMARY KEY NOT NULL,
  `session_id` text NOT NULL,
  `source` text NOT NULL,
  `name` text NOT NULL,
  `aliases_json` text DEFAULT '[]' NOT NULL,
  `scale` text NOT NULL,
  `type` text NOT NULL,
  `parent_location_id` text,
  `description` text NOT NULL,
  `internal_notes` text DEFAULT '' NOT NULL,
  `facilities_json` text DEFAULT '[]' NOT NULL,
  `access_summary` text DEFAULT '' NOT NULL,
  `default_participant_ids_json` text DEFAULT '[]' NOT NULL,
  `required_lore_ids_json` text DEFAULT '[]' NOT NULL,
  `telex_terminal` integer DEFAULT false NOT NULL,
  `visibility` text NOT NULL,
  `known_by_json` text DEFAULT '[]' NOT NULL,
  `created_turn` integer,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL,
  FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `session_location_profile_name` ON `session_location_profiles` (`session_id`,`name`);
--> statement-breakpoint
CREATE INDEX `session_location_profile_parent` ON `session_location_profiles` (`session_id`,`parent_location_id`);
--> statement-breakpoint
CREATE TABLE `session_location_connections` (
  `id` text PRIMARY KEY NOT NULL,
  `session_id` text NOT NULL,
  `from_location_id` text NOT NULL,
  `to_location_id` text NOT NULL,
  `bidirectional` integer DEFAULT true NOT NULL,
  `travel_turns` integer DEFAULT 1 NOT NULL,
  `known` integer DEFAULT true NOT NULL,
  `blocked_reason` text,
  `conditions_json` text DEFAULT '[]' NOT NULL,
  `source` text NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL,
  FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `session_location_connection_pair` ON `session_location_connections` (`session_id`,`from_location_id`,`to_location_id`);
--> statement-breakpoint
CREATE TABLE `location_visit_events` (
  `id` text PRIMARY KEY NOT NULL,
  `session_id` text NOT NULL,
  `turn_id` text,
  `turn_sequence` integer NOT NULL,
  `from_location_id` text,
  `to_location_id` text NOT NULL,
  `path_json` text NOT NULL,
  `discovered` integer DEFAULT false NOT NULL,
  `created_at` text NOT NULL,
  FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade,
  FOREIGN KEY (`turn_id`) REFERENCES `turns`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `location_visit_session_turn` ON `location_visit_events` (`session_id`,`turn_sequence`);
--> statement-breakpoint
CREATE TABLE `location_simulation_jobs` (
  `id` text PRIMARY KEY NOT NULL,
  `session_id` text NOT NULL,
  `kind` text NOT NULL,
  `payload_json` text NOT NULL,
  `timeline_generation` integer NOT NULL,
  `status` text NOT NULL,
  `attempts` integer DEFAULT 0 NOT NULL,
  `last_error_code` text,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL,
  FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `location_simulation_jobs_status` ON `location_simulation_jobs` (`session_id`,`status`);
--> statement-breakpoint
CREATE TABLE `location_reconciliation_audits` (
  `id` text PRIMARY KEY NOT NULL,
  `session_id` text NOT NULL,
  `previous_location_id` text NOT NULL,
  `next_location_id` text NOT NULL,
  `source_turn_id` text,
  `evidence_hash` text NOT NULL,
  `confirmed_at` text NOT NULL,
  FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade,
  FOREIGN KEY (`source_turn_id`) REFERENCES `turns`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `location_reconciliation_session` ON `location_reconciliation_audits` (`session_id`,`confirmed_at`);
--> statement-breakpoint
CREATE VIRTUAL TABLE `session_location_profiles_fts` USING fts5(`location_id` UNINDEXED, `session_id` UNINDEXED, `name`, `aliases`, `description`);
--> statement-breakpoint
CREATE VIRTUAL TABLE `location_visit_events_fts` USING fts5(`event_id` UNINDEXED, `session_id` UNINDEXED, `summary`);
--> statement-breakpoint
ALTER TABLE `turn_knowledge_events` ADD `from_location_id` text;
--> statement-breakpoint
ALTER TABLE `turn_knowledge_events` ADD `to_location_id` text;
--> statement-breakpoint
ALTER TABLE `turn_knowledge_events` ADD `location_path_json` text DEFAULT '[]' NOT NULL;
