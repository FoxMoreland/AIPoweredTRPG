CREATE TABLE `character_dossiers` (
	`id` text PRIMARY KEY NOT NULL,
	`revision_id` text NOT NULL,
	`character_id` text NOT NULL,
	`manifest_json` text NOT NULL,
	FOREIGN KEY (`revision_id`) REFERENCES `world_revisions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `character_dossiers_revision_character` ON `character_dossiers` (`revision_id`,`character_id`);--> statement-breakpoint
CREATE TABLE `dossier_unlocks` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`character_id` text NOT NULL,
	`section_id` text NOT NULL,
	`unlocked_at_turn` integer NOT NULL,
	`reason` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `dossier_unlocks_section` ON `dossier_unlocks` (`session_id`,`character_id`,`section_id`);--> statement-breakpoint
CREATE TABLE `player_notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`type` text NOT NULL,
	`title` text NOT NULL,
	`message` text NOT NULL,
	`entity_id` text,
	`created_turn` integer NOT NULL,
	`read_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `player_notifications_unread` ON `player_notifications` (`session_id`,`read_at`);--> statement-breakpoint
CREATE TABLE `relationship_preference_events` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`character_id` text NOT NULL,
	`preference_id` text NOT NULL,
	`polarity` text NOT NULL,
	`scene_id` text NOT NULL,
	`turn_sequence` integer NOT NULL,
	`deltas_json` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `preference_events_recent` ON `relationship_preference_events` (`session_id`,`character_id`,`preference_id`);--> statement-breakpoint
CREATE TABLE `session_characters` (
	`session_id` text NOT NULL,
	`character_id` text NOT NULL,
	`encountered_at_turn` integer,
	`interaction_count` integer DEFAULT 0 NOT NULL,
	`attitude_band` text,
	`key_impressions_json` text DEFAULT '[]' NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`session_id`, `character_id`),
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `session_world_upgrades` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`previous_revision_id` text NOT NULL,
	`next_revision_id` text NOT NULL,
	`upgraded_at` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `story_archive_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`turn_id` text,
	`sequence` integer NOT NULL,
	`operation` text NOT NULL,
	`status` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`last_error` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`turn_id`) REFERENCES `turns`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `story_archive_jobs_turn` ON `story_archive_jobs` (`session_id`,`sequence`);--> statement-breakpoint
CREATE TABLE `telex_contacts` (
	`session_id` text NOT NULL,
	`character_id` text NOT NULL,
	`number` text NOT NULL,
	`station_name` text NOT NULL,
	`acquired_at_turn` integer NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`session_id`, `character_id`),
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `telex_drafts` (
	`session_id` text NOT NULL,
	`character_id` text NOT NULL,
	`body` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`session_id`, `character_id`),
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `telex_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`character_id` text NOT NULL,
	`direction` text NOT NULL,
	`body` text NOT NULL,
	`status` text NOT NULL,
	`source_turn_id` text,
	`sent_at_turn` integer NOT NULL,
	`reply_to_id` text,
	`read_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_turn_id`) REFERENCES `turns`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `telex_messages_thread` ON `telex_messages` (`session_id`,`character_id`,`sent_at_turn`);--> statement-breakpoint
CREATE TABLE `telex_reply_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`character_id` text NOT NULL,
	`outgoing_message_id` text NOT NULL,
	`due_turn` integer NOT NULL,
	`status` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`last_error_code` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`outgoing_message_id`) REFERENCES `telex_messages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `telex_reply_job_message` ON `telex_reply_jobs` (`outgoing_message_id`);--> statement-breakpoint
ALTER TABLE `action_attempts` ADD `channel` text DEFAULT 'adventure' NOT NULL;--> statement-breakpoint
ALTER TABLE `action_attempts` ADD `target_entity_id` text;--> statement-breakpoint
ALTER TABLE `turns` ADD `channel` text DEFAULT 'adventure' NOT NULL;--> statement-breakpoint
ALTER TABLE `turns` ADD `target_entity_id` text;--> statement-breakpoint
ALTER TABLE `turns` ADD `regeneration_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `turns` ADD `regenerated_at` text;