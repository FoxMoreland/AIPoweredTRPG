ALTER TABLE `model_call_records` ADD `finish_reason` text;--> statement-breakpoint
ALTER TABLE `model_call_records` ADD `returned_fields_json` text;--> statement-breakpoint
ALTER TABLE `model_call_records` ADD `error_detail` text;