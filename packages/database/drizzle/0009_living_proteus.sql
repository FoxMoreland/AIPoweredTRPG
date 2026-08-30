CREATE TABLE `character_events` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`turn_sequence` integer NOT NULL,
	`participant_ids_json` text NOT NULL,
	`location_id` text,
	`world_time` text NOT NULL,
	`kind` text NOT NULL,
	`summary` text NOT NULL,
	`relationship_ids_json` text DEFAULT '[]' NOT NULL,
	`quest_ids_json` text DEFAULT '[]' NOT NULL,
	`plot_ids_json` text DEFAULT '[]' NOT NULL,
	`fact_ids_json` text DEFAULT '[]' NOT NULL,
	`visibility` text NOT NULL,
	`known_by_json` text DEFAULT '[]' NOT NULL,
	`evidence_ids_json` text DEFAULT '[]' NOT NULL,
	`dedupe_key` text NOT NULL,
	`source_turn_id` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_turn_id`) REFERENCES `turns`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `character_events_dedupe` ON `character_events` (`session_id`,`dedupe_key`);--> statement-breakpoint
CREATE INDEX `character_events_turn` ON `character_events` (`session_id`,`turn_sequence`);--> statement-breakpoint
CREATE TABLE `character_relationships` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`source_character_id` text NOT NULL,
	`target_character_id` text NOT NULL,
	`kind` text NOT NULL,
	`bidirectional` integer DEFAULT false NOT NULL,
	`public_label` text DEFAULT '' NOT NULL,
	`closeness` integer DEFAULT 0 NOT NULL,
	`trust` integer DEFAULT 0 NOT NULL,
	`tension` integer DEFAULT 0 NOT NULL,
	`influence` integer DEFAULT 0 NOT NULL,
	`responsibility` integer DEFAULT 0 NOT NULL,
	`facts_json` text DEFAULT '[]' NOT NULL,
	`visibility` text NOT NULL,
	`known_by_json` text DEFAULT '[]' NOT NULL,
	`evidence_ids_json` text DEFAULT '[]' NOT NULL,
	`started_turn` integer NOT NULL,
	`ended_turn` integer,
	`last_changed_turn` integer NOT NULL,
	`last_event_id` text,
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `character_relationships_edge` ON `character_relationships` (`session_id`,`source_character_id`,`target_character_id`,`kind`);--> statement-breakpoint
CREATE INDEX `character_relationships_target` ON `character_relationships` (`session_id`,`target_character_id`);--> statement-breakpoint
CREATE TABLE `npc_simulation_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`kind` text NOT NULL,
	`turn_sequence` integer NOT NULL,
	`timeline_generation` integer NOT NULL,
	`payload_json` text NOT NULL,
	`status` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`last_error_code` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `npc_simulation_jobs_pending` ON `npc_simulation_jobs` (`session_id`,`status`,`turn_sequence`);--> statement-breakpoint
CREATE TABLE `session_character_profiles` (
	`session_id` text NOT NULL,
	`character_id` text NOT NULL,
	`source` text NOT NULL,
	`tier` text NOT NULL,
	`profile_level` text NOT NULL,
	`profile_json` text NOT NULL,
	`dedupe_key` text NOT NULL,
	`created_turn` integer NOT NULL,
	`updated_turn` integer NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`session_id`, `character_id`),
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `session_character_profiles_dedupe` ON `session_character_profiles` (`session_id`,`dedupe_key`);--> statement-breakpoint
CREATE TABLE `world_character_catalog` (
	`id` text PRIMARY KEY NOT NULL,
	`revision_id` text NOT NULL,
	`character_id` text NOT NULL,
	`manifest_json` text NOT NULL,
	FOREIGN KEY (`revision_id`) REFERENCES `world_revisions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `world_character_catalog_revision_character` ON `world_character_catalog` (`revision_id`,`character_id`);
--> statement-breakpoint
CREATE VIRTUAL TABLE `session_character_profiles_fts` USING fts5(
	`session_id` UNINDEXED,
	`character_id` UNINDEXED,
	`profile`,
	tokenize = 'unicode61'
);
--> statement-breakpoint
CREATE TRIGGER `session_character_profiles_fts_insert` AFTER INSERT ON `session_character_profiles` BEGIN
	INSERT INTO `session_character_profiles_fts` (`session_id`, `character_id`, `profile`)
	VALUES (new.`session_id`, new.`character_id`, new.`profile_json`);
END;
--> statement-breakpoint
CREATE TRIGGER `session_character_profiles_fts_update` AFTER UPDATE ON `session_character_profiles` BEGIN
	DELETE FROM `session_character_profiles_fts` WHERE `session_id` = old.`session_id` AND `character_id` = old.`character_id`;
	INSERT INTO `session_character_profiles_fts` (`session_id`, `character_id`, `profile`)
	VALUES (new.`session_id`, new.`character_id`, new.`profile_json`);
END;
--> statement-breakpoint
CREATE TRIGGER `session_character_profiles_fts_delete` AFTER DELETE ON `session_character_profiles` BEGIN
	DELETE FROM `session_character_profiles_fts` WHERE `session_id` = old.`session_id` AND `character_id` = old.`character_id`;
END;
--> statement-breakpoint
CREATE VIRTUAL TABLE `character_relationships_fts` USING fts5(
	`id` UNINDEXED,
	`session_id` UNINDEXED,
	`label`,
	`facts`,
	tokenize = 'unicode61'
);
--> statement-breakpoint
CREATE TRIGGER `character_relationships_fts_insert` AFTER INSERT ON `character_relationships` BEGIN
	INSERT INTO `character_relationships_fts` (`id`, `session_id`, `label`, `facts`)
	VALUES (new.`id`, new.`session_id`, coalesce(new.`public_label`, ''), new.`facts_json`);
END;
--> statement-breakpoint
CREATE TRIGGER `character_relationships_fts_update` AFTER UPDATE ON `character_relationships` BEGIN
	DELETE FROM `character_relationships_fts` WHERE `id` = old.`id`;
	INSERT INTO `character_relationships_fts` (`id`, `session_id`, `label`, `facts`)
	VALUES (new.`id`, new.`session_id`, coalesce(new.`public_label`, ''), new.`facts_json`);
END;
--> statement-breakpoint
CREATE TRIGGER `character_relationships_fts_delete` AFTER DELETE ON `character_relationships` BEGIN
	DELETE FROM `character_relationships_fts` WHERE `id` = old.`id`;
END;
--> statement-breakpoint
CREATE VIRTUAL TABLE `character_events_fts` USING fts5(
	`id` UNINDEXED,
	`session_id` UNINDEXED,
	`summary`,
	`participants`,
	`tags`,
	tokenize = 'unicode61'
);
--> statement-breakpoint
CREATE TRIGGER `character_events_fts_insert` AFTER INSERT ON `character_events` BEGIN
	INSERT INTO `character_events_fts` (`id`, `session_id`, `summary`, `participants`, `tags`)
	VALUES (new.`id`, new.`session_id`, new.`summary`, new.`participant_ids_json`, new.`plot_ids_json`);
END;
--> statement-breakpoint
CREATE TRIGGER `character_events_fts_update` AFTER UPDATE ON `character_events` BEGIN
	DELETE FROM `character_events_fts` WHERE `id` = old.`id`;
	INSERT INTO `character_events_fts` (`id`, `session_id`, `summary`, `participants`, `tags`)
	VALUES (new.`id`, new.`session_id`, new.`summary`, new.`participant_ids_json`, new.`plot_ids_json`);
END;
--> statement-breakpoint
CREATE TRIGGER `character_events_fts_delete` AFTER DELETE ON `character_events` BEGIN
	DELETE FROM `character_events_fts` WHERE `id` = old.`id`;
END;
