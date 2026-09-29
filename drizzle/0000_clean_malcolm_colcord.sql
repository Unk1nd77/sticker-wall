CREATE TABLE `accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`balance` integer NOT NULL,
	`inventory` text NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	`migrated` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `actions` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`result` text NOT NULL,
	`applied` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `placements` (
	`id` text PRIMARY KEY NOT NULL,
	`sticker_id` text NOT NULL,
	`owner` text NOT NULL,
	`x` real NOT NULL,
	`y` real NOT NULL,
	`size` real NOT NULL,
	`rotation` real NOT NULL,
	`hp` integer NOT NULL,
	`max_hp` integer NOT NULL,
	`shield_until` integer NOT NULL,
	`placed_at` integer NOT NULL,
	`layer` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `placements_xy` ON `placements` (`x`,`y`);--> statement-breakpoint
CREATE INDEX `placements_owner` ON `placements` (`owner`);--> statement-breakpoint
CREATE TABLE `world` (
	`id` integer PRIMARY KEY NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL
);
