CREATE TABLE `reasons` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`recommendation_id` integer NOT NULL,
	`source` text NOT NULL,
	`seed_mbid` text NOT NULL,
	`seed_name` text NOT NULL,
	`added_at` integer NOT NULL,
	FOREIGN KEY (`recommendation_id`) REFERENCES `recommendations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reasons_recommendation_source_seed_unique` ON `reasons` (`recommendation_id`,`source`,`seed_mbid`);--> statement-breakpoint
CREATE TABLE `recommendations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`listener_id` text NOT NULL,
	`mbid` text NOT NULL,
	`name` text NOT NULL,
	`spotify_id` text,
	`triage` text DEFAULT 'untriaged' NOT NULL,
	FOREIGN KEY (`listener_id`) REFERENCES `listeners`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `recommendations_listener_mbid_unique` ON `recommendations` (`listener_id`,`mbid`);