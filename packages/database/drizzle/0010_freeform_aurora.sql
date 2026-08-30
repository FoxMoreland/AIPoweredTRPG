CREATE TABLE `freeform_progression_migrations` (
	`session_id` text PRIMARY KEY NOT NULL,
	`previous_schema_version` integer NOT NULL,
	`migrated_at` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
