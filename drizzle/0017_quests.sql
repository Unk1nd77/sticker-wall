-- Tasks of the day, a streak of days and achievements (worker/quests.js; the owner's decision of 10 October 2026).
-- quests: the account's record of them, as JSON: today's counters and what of today is paid, the streak, the lifetime
-- counts, the achievements paid, the coins this layer has paid in all. Empty until the account's first action counts
-- in it. It is written only by the account's own actions, each under the account's version like the balance.
ALTER TABLE accounts ADD COLUMN quests text NOT NULL DEFAULT '';
--> statement-breakpoint
-- quest_stood: the longest any sticker of this account is known to have stood alive, in milliseconds. It is written
-- by whoever destroys that sticker, in the paste that does it, and only ever grows; a sticker that still stands is
-- measured when the account is read.
ALTER TABLE accounts ADD COLUMN quest_stood integer NOT NULL DEFAULT 0;
--> statement-breakpoint
-- The oldest sticker of an account that still stands, found in one step: the account's state and every answer to an
-- action read it. No data changes; without the index the same row is found through the owner's other stickers.
CREATE INDEX placements_owner_alive ON placements (owner,placed_at) WHERE hp>0;
