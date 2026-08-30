CREATE TABLE `action_attempts` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`idempotency_key` text NOT NULL,
	`player_text` text NOT NULL,
	`input_mode` text DEFAULT 'action' NOT NULL,
	`freedom` integer DEFAULT 50 NOT NULL,
	`detail` integer DEFAULT 65 NOT NULL,
	`channel` text DEFAULT 'adventure' NOT NULL,
	`target_entity_id` text,
	`expected_revision` integer NOT NULL,
	`status` text NOT NULL,
	`stage_label` text NOT NULL,
	`turn_id` text,
	`error_code` text,
	`error_detail` text,
	`execution_started_at` text,
	`execution_deadline_at` text,
	`active_node_id` text,
	`active_role` text,
	`active_call_started_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`turn_id`) REFERENCES `turns`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `action_attempts_session_idempotency` ON `action_attempts` (`session_id`,`idempotency_key`);--> statement-breakpoint
CREATE INDEX `action_attempts_session_status` ON `action_attempts` (`session_id`,`status`);--> statement-breakpoint
CREATE TABLE `attempt_failures` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`attempt_id` text NOT NULL,
	`checkpoint_node_id` text,
	`failed_role` text,
	`failed_stage` text,
	`failure_class` text NOT NULL,
	`error_code` text NOT NULL,
	`error_detail` text NOT NULL,
	`retryable_at_checkpoint` integer NOT NULL,
	`reusable_checkpoint_count` integer DEFAULT 0 NOT NULL,
	`retry_ordinal` integer DEFAULT 0 NOT NULL,
	`resolved_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`attempt_id`) REFERENCES `action_attempts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `attempt_failures_attempt` ON `attempt_failures` (`session_id`,`attempt_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `attempt_stage_checkpoints` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`attempt_id` text NOT NULL,
	`node_id` text NOT NULL,
	`stage` text NOT NULL,
	`role` text,
	`status` text NOT NULL,
	`input_hash` text NOT NULL,
	`context_hash` text NOT NULL,
	`upstream_hash` text NOT NULL,
	`state_revision` integer NOT NULL,
	`timeline_generation` integer NOT NULL,
	`schema_version` text NOT NULL,
	`artifact_json` text NOT NULL,
	`artifact_hash` text NOT NULL,
	`model_config_snapshot_json` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`invalidated_at` text,
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`attempt_id`) REFERENCES `action_attempts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `attempt_stage_checkpoints_node` ON `attempt_stage_checkpoints` (`attempt_id`,`node_id`,`input_hash`);--> statement-breakpoint
CREATE INDEX `attempt_stage_checkpoints_attempt` ON `attempt_stage_checkpoints` (`session_id`,`attempt_id`,`status`);--> statement-breakpoint
CREATE TABLE `blocked_continuity_drafts` (
	`attempt_id` text PRIMARY KEY NOT NULL,
	`narration` text NOT NULL,
	`hard_conflicts_json` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`attempt_id`) REFERENCES `action_attempts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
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
CREATE TABLE `character_dossiers` (
	`id` text PRIMARY KEY NOT NULL,
	`revision_id` text NOT NULL,
	`character_id` text NOT NULL,
	`manifest_json` text NOT NULL,
	FOREIGN KEY (`revision_id`) REFERENCES `world_revisions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `character_dossiers_revision_character` ON `character_dossiers` (`revision_id`,`character_id`);--> statement-breakpoint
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
CREATE TABLE `game_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`world_id` text NOT NULL,
	`title` text NOT NULL,
	`world_revision_id` text,
	`campaign_id` text,
	`model_profile_id` text,
	`timeline_generation` integer DEFAULT 0 NOT NULL,
	`undo_floor_sequence` integer DEFAULT 0 NOT NULL,
	`parent_session_id` text,
	`branch_from_sequence` integer,
	`branch_anchor_type` text,
	`branch_anchor_id` text,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`todo_tracking_epoch` text DEFAULT 'legacy' NOT NULL,
	`todo_baseline_turn_id` text,
	FOREIGN KEY (`world_id`) REFERENCES `world_packages`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`world_revision_id`) REFERENCES `world_revisions`(`id`) ON UPDATE no action ON DELETE restrict
);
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
CREATE INDEX `location_reconciliation_session` ON `location_reconciliation_audits` (`session_id`,`confirmed_at`);--> statement-breakpoint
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
CREATE INDEX `location_simulation_jobs_status` ON `location_simulation_jobs` (`session_id`,`status`);--> statement-breakpoint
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
CREATE INDEX `location_visit_session_turn` ON `location_visit_events` (`session_id`,`turn_sequence`);--> statement-breakpoint
CREATE TABLE `lore_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`world_id` text NOT NULL,
	`type` text NOT NULL,
	`title` text NOT NULL,
	`metadata_json` text NOT NULL,
	`content` text NOT NULL,
	`source_path` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`world_id`) REFERENCES `world_packages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `lore_entries_world_id_source_path` ON `lore_entries` (`world_id`,`source_path`);--> statement-breakpoint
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
	`finish_reason` text,
	`returned_fields_json` text,
	`status` text NOT NULL,
	`error_code` text,
	`error_detail` text,
	`checkpoint_node_id` text,
	`retry_ordinal` integer DEFAULT 0 NOT NULL,
	`model_source` text DEFAULT 'primary' NOT NULL,
	`input_hash` text,
	`output_hash` text,
	`provider` text,
	`endpoint` text,
	`status_code` integer,
	`upstream_type` text,
	`upstream_code` text,
	`upstream_message` text,
	`request_id` text,
	`retry_after_ms` integer,
	`input_token_estimate` integer,
	`output_token_limit` integer,
	`context_window` integer,
	`context_trimmed_entries_json` text,
	`failure_class` text,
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
	`input_json` text,
	`selected` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`turn_id`) REFERENCES `turns`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `narrative_versions_turn_version` ON `narrative_versions` (`turn_id`,`version`);--> statement-breakpoint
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
	`tracking_epoch` text DEFAULT 'legacy' NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_turn_id`) REFERENCES `turns`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`resolved_turn_id`) REFERENCES `turns`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `open_threads_session_dedupe_epoch` ON `open_threads` (`session_id`,`dedupe_key`,`tracking_epoch`);--> statement-breakpoint
CREATE INDEX `open_threads_session_status` ON `open_threads` (`session_id`,`status`);--> statement-breakpoint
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
CREATE TABLE `post_turn_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`turn_id` text NOT NULL,
	`kind` text NOT NULL,
	`status` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`last_error_code` text,
	`role` text,
	`primary_model` text,
	`fallback_model` text,
	`model_source` text,
	`failure_class` text,
	`last_error_detail` text,
	`dependency_job_id` text,
	`next_retry_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`turn_id`) REFERENCES `turns`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `post_turn_jobs_turn_kind` ON `post_turn_jobs` (`turn_id`,`kind`);--> statement-breakpoint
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
CREATE TABLE `session_checkpoints` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`sequence` integer NOT NULL,
	`turn_id` text,
	`schema_version` integer DEFAULT 1 NOT NULL,
	`snapshot_json` text NOT NULL,
	`checksum` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` text NOT NULL,
	`sealed_at` text,
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `session_checkpoints_sequence` ON `session_checkpoints` (`session_id`,`sequence`);--> statement-breakpoint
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
CREATE UNIQUE INDEX `session_location_connection_pair` ON `session_location_connections` (`session_id`,`from_location_id`,`to_location_id`);--> statement-breakpoint
CREATE TABLE `session_location_profiles` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`source` text NOT NULL,
	`name` text NOT NULL,
	`aliases_json` text DEFAULT '[]' NOT NULL,
	`scale` text NOT NULL,
	`type` text NOT NULL,
	`parent_location_id` text,
	`area_id` text DEFAULT 'legacy' NOT NULL,
	`is_gate` integer DEFAULT false NOT NULL,
	`owner_character_ids_json` text DEFAULT '[]' NOT NULL,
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
CREATE UNIQUE INDEX `session_location_profile_name` ON `session_location_profiles` (`session_id`,`name`);--> statement-breakpoint
CREATE INDEX `session_location_profile_parent` ON `session_location_profiles` (`session_id`,`parent_location_id`);--> statement-breakpoint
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
CREATE TABLE `session_states` (
	`session_id` text PRIMARY KEY NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	`state_json` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `session_timeline_operations` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`idempotency_key` text NOT NULL,
	`kind` text NOT NULL,
	`from_sequence` integer NOT NULL,
	`to_sequence` integer NOT NULL,
	`target_session_id` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `session_timeline_operations_idempotency` ON `session_timeline_operations` (`session_id`,`idempotency_key`);--> statement-breakpoint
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
	`origin` text DEFAULT 'player' NOT NULL,
	`phase` text DEFAULT 'after_action' NOT NULL,
	`ordinal` integer DEFAULT 0 NOT NULL,
	`referenced_fact_ids_json` text DEFAULT '[]' NOT NULL,
	`dispatch_job_id` text,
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
	`from_location_id` text,
	`to_location_id` text,
	`location_path_json` text DEFAULT '[]' NOT NULL,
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
CREATE TABLE `turns` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`sequence` integer NOT NULL,
	`player_action_json` text NOT NULL,
	`resolution_json` text NOT NULL,
	`narration` text NOT NULL,
	`channel` text DEFAULT 'adventure' NOT NULL,
	`target_entity_id` text,
	`regeneration_count` integer DEFAULT 0 NOT NULL,
	`regenerated_at` text,
	`model_metadata_json` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `game_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `turns_session_id_sequence` ON `turns` (`session_id`,`sequence`);--> statement-breakpoint
CREATE TABLE `world_character_catalog` (
	`id` text PRIMARY KEY NOT NULL,
	`revision_id` text NOT NULL,
	`character_id` text NOT NULL,
	`manifest_json` text NOT NULL,
	FOREIGN KEY (`revision_id`) REFERENCES `world_revisions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `world_character_catalog_revision_character` ON `world_character_catalog` (`revision_id`,`character_id`);--> statement-breakpoint
CREATE TABLE `world_packages` (
	`id` text PRIMARY KEY NOT NULL,
	`version` text NOT NULL,
	`title` text NOT NULL,
	`locale` text NOT NULL,
	`manifest_json` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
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
CREATE UNIQUE INDEX `world_revisions_world_version` ON `world_revisions` (`world_id`,`version`);