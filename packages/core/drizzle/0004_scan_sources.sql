CREATE TABLE `scan_sources` (
	`id` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`board` text NOT NULL,
	`label` text,
	`enabled` integer DEFAULT true NOT NULL,
	`interval_hours` integer DEFAULT 12 NOT NULL,
	`last_run_at` integer,
	`last_result` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `scan_sources_board_uq` ON `scan_sources` (`type`,`board`);