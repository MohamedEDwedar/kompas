ALTER TABLE `accounts` ADD `joint_since` text;--> statement-breakpoint
ALTER TABLE `accounts` ADD `joint_until` text;--> statement-breakpoint
ALTER TABLE `commitments` ADD `on_joint` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `income_sources` ADD `on_joint` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `share_members` ADD `joint_json` text;