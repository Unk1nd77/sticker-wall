-- Retention. The UTC day ('YYYY-MM-DD') this account last opened its free daily case; empty: never.
ALTER TABLE accounts ADD COLUMN daily_day text NOT NULL DEFAULT '';
--> statement-breakpoint
-- Coins earned for destroying other players' stickers: the UTC day they were earned on and how many that day (the daily cap).
ALTER TABLE accounts ADD COLUMN bounty_day text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE accounts ADD COLUMN bounty_earned integer NOT NULL DEFAULT 0;
--> statement-breakpoint
-- Collection progress: every sticker an account has ever obtained, kept after the last copy is used (the inventory
-- only holds copies in hand). collection_seeded is 0 for accounts older than this table: what they hold is recorded
-- the first time they are read (the worker knows which ids are aliases of one image, SQL does not).
CREATE TABLE collected (account text NOT NULL, sticker_id text NOT NULL, first_at integer NOT NULL, PRIMARY KEY (account, sticker_id));
--> statement-breakpoint
ALTER TABLE accounts ADD COLUMN collection_seeded integer NOT NULL DEFAULT 0;
