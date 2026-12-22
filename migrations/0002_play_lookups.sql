CREATE TABLE `play_lookups` (
	`listener_id` text NOT NULL,
	`artist_name` text NOT NULL,
	`track_name` text NOT NULL,
	`status` text NOT NULL,
	`artist_mbids` text,
	`recording_mbid` text,
	`release_group_mbid` text,
	`looked_up_at` integer NOT NULL,
	PRIMARY KEY(`listener_id`, `artist_name`, `track_name`),
	FOREIGN KEY (`listener_id`) REFERENCES `listeners`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `plays` ADD `artist_mbids` text;--> statement-breakpoint
ALTER TABLE `plays` ADD `recording_mbid` text;--> statement-breakpoint
ALTER TABLE `plays` ADD `release_group_mbid` text;--> statement-breakpoint
CREATE INDEX `plays_listener_names_idx` ON `plays` (`listener_id`,`artist_name`,`track_name`);