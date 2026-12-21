CREATE TABLE `plays` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`listener_id` text NOT NULL,
	`kind` text NOT NULL,
	`source` text NOT NULL,
	`music_service` text,
	`listened_at` integer NOT NULL,
	`track_name` text NOT NULL,
	`artist_name` text NOT NULL,
	`album_name` text,
	`spotify_track_uri` text,
	`ms_played` integer,
	`reason_start` text,
	`reason_end` text,
	`shuffle` integer,
	`skipped` integer,
	`offline` integer,
	`platform` text,
	`conn_country` text,
	FOREIGN KEY (`listener_id`) REFERENCES `listeners`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `plays_listener_listened_at_track_unique` ON `plays` (`listener_id`,`listened_at`,`track_name`);