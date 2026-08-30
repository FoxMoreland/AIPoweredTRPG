ALTER TABLE `action_attempts` ADD `input_mode` text DEFAULT 'action' NOT NULL;--> statement-breakpoint
ALTER TABLE `action_attempts` ADD `freedom` integer DEFAULT 50 NOT NULL;--> statement-breakpoint
ALTER TABLE `narrative_versions` ADD `input_json` text;