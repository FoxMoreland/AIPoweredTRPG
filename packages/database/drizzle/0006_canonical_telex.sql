CREATE TABLE `telex_dispatch_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`character_id` text NOT NULL,
	`kind` text NOT NULL,
	`reply_to_message_id` text,
	`trigger_turn_id` text,
	`purpose` text NOT NULL,
	`required_fact_ids_json` text DEFAULT '[]' NOT NULL,
	`due_turn` integer NOT NULL,
	`dedupe_key` text NOT NULL,
	`status` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`last_error_code` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`reply_to_message_id`) REFERENCES `telex_messages`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`trigger_turn_id`) REFERENCES `turns`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `telex_dispatch_jobs_dedupe` ON `telex_dispatch_jobs` (`session_id`,`dedupe_key`);--> statement-breakpoint
CREATE INDEX `telex_dispatch_jobs_due` ON `telex_dispatch_jobs` (`session_id`,`status`,`due_turn`);--> statement-breakpoint
CREATE TABLE `turn_knowledge_events` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`turn_id` text NOT NULL,
	`turn_sequence` integer NOT NULL,
	`summary` text NOT NULL,
	`entity_ids_json` text NOT NULL,
	`fact_ids_json` text NOT NULL,
	`tags_json` text NOT NULL,
	`location_id` text,
	`plot_ids_json` text NOT NULL,
	`known_by_json` text NOT NULL,
	`visibility` text NOT NULL,
	`source` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`turn_id`) REFERENCES `turns`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `turn_knowledge_events_session_turn` ON `turn_knowledge_events` (`session_id`,`turn_sequence`);--> statement-breakpoint
ALTER TABLE `telex_messages` ADD `origin` text DEFAULT 'player' NOT NULL;--> statement-breakpoint
ALTER TABLE `telex_messages` ADD `phase` text DEFAULT 'after_action' NOT NULL;--> statement-breakpoint
ALTER TABLE `telex_messages` ADD `ordinal` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `telex_messages` ADD `referenced_fact_ids_json` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `telex_messages` ADD `dispatch_job_id` text;
--> statement-breakpoint
UPDATE `telex_messages`
SET `origin` = CASE WHEN `direction` = 'incoming' THEN 'reply' ELSE 'player' END,
    `phase` = CASE WHEN `direction` = 'incoming' THEN 'after_narration' ELSE 'after_action' END,
    `ordinal` = CASE WHEN `direction` = 'incoming' THEN 30 ELSE 10 END;
--> statement-breakpoint
INSERT OR IGNORE INTO `telex_dispatch_jobs`
(`id`, `session_id`, `character_id`, `kind`, `reply_to_message_id`, `trigger_turn_id`,
 `purpose`, `required_fact_ids_json`, `due_turn`, `dedupe_key`, `status`, `attempts`,
 `last_error_code`, `created_at`, `updated_at`)
SELECT `id`, `session_id`, `character_id`, 'reply', `outgoing_message_id`, NULL,
       '回复玩家来电', '[]', `due_turn`, 'reply:' || `outgoing_message_id`,
       CASE WHEN `status` = 'completed' THEN 'completed' ELSE `status` END,
       `attempts`, `last_error_code`, `created_at`, `updated_at`
FROM `telex_reply_jobs`;
--> statement-breakpoint
CREATE VIRTUAL TABLE `turn_knowledge_events_fts` USING fts5(
  `id` UNINDEXED,
  `session_id` UNINDEXED,
  `summary`,
  `tags`
);
--> statement-breakpoint
CREATE TRIGGER `turn_knowledge_events_ai` AFTER INSERT ON `turn_knowledge_events` BEGIN
  INSERT INTO `turn_knowledge_events_fts` (`id`, `session_id`, `summary`, `tags`)
  VALUES (new.`id`, new.`session_id`, new.`summary`, new.`tags_json`);
END;
--> statement-breakpoint
CREATE TRIGGER `turn_knowledge_events_ad` AFTER DELETE ON `turn_knowledge_events` BEGIN
  DELETE FROM `turn_knowledge_events_fts` WHERE `id` = old.`id`;
END;
--> statement-breakpoint
CREATE TRIGGER `turn_knowledge_events_au` AFTER UPDATE ON `turn_knowledge_events` BEGIN
  DELETE FROM `turn_knowledge_events_fts` WHERE `id` = old.`id`;
  INSERT INTO `turn_knowledge_events_fts` (`id`, `session_id`, `summary`, `tags`)
  VALUES (new.`id`, new.`session_id`, new.`summary`, new.`tags_json`);
END;
--> statement-breakpoint
CREATE VIRTUAL TABLE `telex_messages_fts` USING fts5(
  `id` UNINDEXED,
  `session_id` UNINDEXED,
  `character_id` UNINDEXED,
  `body`
);
--> statement-breakpoint
INSERT INTO `telex_messages_fts` (`id`, `session_id`, `character_id`, `body`)
SELECT `id`, `session_id`, `character_id`, `body` FROM `telex_messages`;
--> statement-breakpoint
CREATE TRIGGER `telex_messages_ai` AFTER INSERT ON `telex_messages` BEGIN
  INSERT INTO `telex_messages_fts` (`id`, `session_id`, `character_id`, `body`)
  VALUES (new.`id`, new.`session_id`, new.`character_id`, new.`body`);
END;
--> statement-breakpoint
CREATE TRIGGER `telex_messages_ad` AFTER DELETE ON `telex_messages` BEGIN
  DELETE FROM `telex_messages_fts` WHERE `id` = old.`id`;
END;
--> statement-breakpoint
CREATE TRIGGER `telex_messages_au` AFTER UPDATE ON `telex_messages` BEGIN
  DELETE FROM `telex_messages_fts` WHERE `id` = old.`id`;
  INSERT INTO `telex_messages_fts` (`id`, `session_id`, `character_id`, `body`)
  VALUES (new.`id`, new.`session_id`, new.`character_id`, new.`body`);
END;
--> statement-breakpoint
UPDATE `story_archive_jobs`
SET `status` = 'pending', `last_error` = NULL, `updated_at` = CURRENT_TIMESTAMP
WHERE (`session_id`, `sequence`) IN (
  SELECT `session_id`, `sent_at_turn` FROM `telex_messages`
);
