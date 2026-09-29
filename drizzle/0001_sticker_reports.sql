CREATE TABLE `sticker_reports` (
  `id` text PRIMARY KEY NOT NULL,
  `sticker_id` text NOT NULL,
  `owner` text NOT NULL,
  `reason` text NOT NULL,
  `created_at` integer NOT NULL
);
CREATE INDEX `sticker_reports_sticker` ON `sticker_reports` (`sticker_id`);
