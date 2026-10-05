-- Per-account action limit (worker/rate-limit.js): one row per account with two fixed windows, a short burst and a minute.
-- Every action reads and bumps it in one statement by primary key, so no extra index is needed.
CREATE TABLE `rate_limits` (
	`owner` text PRIMARY KEY NOT NULL,
	`burst_start` integer NOT NULL,
	`burst_count` integer NOT NULL,
	`minute_start` integer NOT NULL,
	`minute_count` integer NOT NULL
);
