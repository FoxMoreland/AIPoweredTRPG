CREATE TABLE `memory_links` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`source_type` text NOT NULL,
	`source_id` text NOT NULL,
	`target_type` text NOT NULL,
	`target_id` text NOT NULL,
	`relation` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `memory_links_source` ON `memory_links` (`session_id`,`source_type`,`source_id`);--> statement-breakpoint
CREATE TABLE `memory_records` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`layer` text NOT NULL,
	`kind` text NOT NULL,
	`truth_status` text NOT NULL,
	`visibility` text NOT NULL,
	`title` text NOT NULL,
	`summary` text NOT NULL,
	`content` text NOT NULL,
	`importance` integer NOT NULL,
	`entity_ids_json` text NOT NULL,
	`location_ids_json` text NOT NULL,
	`plot_ids_json` text NOT NULL,
	`tags_json` text NOT NULL,
	`known_by_json` text NOT NULL,
	`source_turn_id` text,
	`source_turn_sequence` integer,
	`state_revision` integer NOT NULL,
	`superseded_by_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_turn_id`) REFERENCES `turns`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `memory_records_session_kind` ON `memory_records` (`session_id`,`kind`);--> statement-breakpoint
CREATE INDEX `memory_records_session_created` ON `memory_records` (`session_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `open_threads` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`title` text NOT NULL,
	`summary` text NOT NULL,
	`kind` text NOT NULL,
	`importance` integer NOT NULL,
	`source` text NOT NULL,
	`entity_ids_json` text NOT NULL,
	`location_ids_json` text NOT NULL,
	`plot_ids_json` text NOT NULL,
	`tags_json` text NOT NULL,
	`visibility` text NOT NULL,
	`known_by_json` text NOT NULL,
	`activation_rules_json` text NOT NULL,
	`completion_rules_json` text NOT NULL,
	`source_turn_id` text,
	`source_turn_sequence` integer,
	`state_revision` integer NOT NULL,
	`resolved_turn_id` text,
	`resolved_turn_sequence` integer,
	`historical_memory_id` text,
	`dedupe_key` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_turn_id`) REFERENCES `turns`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`resolved_turn_id`) REFERENCES `turns`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `open_threads_session_dedupe` ON `open_threads` (`session_id`,`dedupe_key`);--> statement-breakpoint
CREATE INDEX `open_threads_session_status` ON `open_threads` (`session_id`,`status`);
--> statement-breakpoint
CREATE VIRTUAL TABLE `open_threads_fts` USING fts5(
	`id` UNINDEXED,
	`session_id` UNINDEXED,
	`title`,
	`summary`,
	`tags`,
	`entities`,
	tokenize = 'unicode61'
);
--> statement-breakpoint
CREATE TRIGGER `open_threads_fts_insert` AFTER INSERT ON `open_threads` BEGIN
	INSERT INTO `open_threads_fts` (`id`, `session_id`, `title`, `summary`, `tags`, `entities`)
	VALUES (new.`id`, new.`session_id`, new.`title`, new.`summary`, new.`tags_json`, new.`entity_ids_json`);
END;
--> statement-breakpoint
CREATE TRIGGER `open_threads_fts_update` AFTER UPDATE ON `open_threads` BEGIN
	DELETE FROM `open_threads_fts` WHERE `id` = old.`id`;
	INSERT INTO `open_threads_fts` (`id`, `session_id`, `title`, `summary`, `tags`, `entities`)
	VALUES (new.`id`, new.`session_id`, new.`title`, new.`summary`, new.`tags_json`, new.`entity_ids_json`);
END;
--> statement-breakpoint
CREATE TRIGGER `open_threads_fts_delete` AFTER DELETE ON `open_threads` BEGIN
	DELETE FROM `open_threads_fts` WHERE `id` = old.`id`;
END;
--> statement-breakpoint
CREATE VIRTUAL TABLE `memory_records_fts` USING fts5(
	`id` UNINDEXED,
	`session_id` UNINDEXED,
	`title`,
	`summary`,
	`content`,
	`tags`,
	`entities`,
	tokenize = 'unicode61'
);
--> statement-breakpoint
CREATE TRIGGER `memory_records_fts_insert` AFTER INSERT ON `memory_records` BEGIN
	INSERT INTO `memory_records_fts` (`id`, `session_id`, `title`, `summary`, `content`, `tags`, `entities`)
	VALUES (new.`id`, new.`session_id`, new.`title`, new.`summary`, new.`content`, new.`tags_json`, new.`entity_ids_json`);
END;
--> statement-breakpoint
CREATE TRIGGER `memory_records_fts_update` AFTER UPDATE ON `memory_records` BEGIN
	DELETE FROM `memory_records_fts` WHERE `id` = old.`id`;
	INSERT INTO `memory_records_fts` (`id`, `session_id`, `title`, `summary`, `content`, `tags`, `entities`)
	VALUES (new.`id`, new.`session_id`, new.`title`, new.`summary`, new.`content`, new.`tags_json`, new.`entity_ids_json`);
END;
--> statement-breakpoint
CREATE TRIGGER `memory_records_fts_delete` AFTER DELETE ON `memory_records` BEGIN
	DELETE FROM `memory_records_fts` WHERE `id` = old.`id`;
END;
