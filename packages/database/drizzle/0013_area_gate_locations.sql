ALTER TABLE `session_location_profiles` ADD `area_id` text DEFAULT 'legacy' NOT NULL;
--> statement-breakpoint
ALTER TABLE `session_location_profiles` ADD `is_gate` integer DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE `session_location_profiles` ADD `owner_character_ids_json` text DEFAULT '[]' NOT NULL;
