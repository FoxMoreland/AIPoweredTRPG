CREATE TABLE `blocked_continuity_drafts` (
	`attempt_id` text PRIMARY KEY NOT NULL,
	`narration` text NOT NULL,
	`hard_conflicts_json` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`attempt_id`) REFERENCES `action_attempts`(`id`) ON UPDATE no action ON DELETE cascade
);
