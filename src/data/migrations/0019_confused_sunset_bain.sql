ALTER TABLE `tasks` ADD `source_ref` text;--> statement-breakpoint
CREATE UNIQUE INDEX `tasks_source_ref_idx` ON `tasks` (`source_ref`);