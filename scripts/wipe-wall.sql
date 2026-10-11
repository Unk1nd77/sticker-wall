-- THE LAUNCH WIPE: takes every sticker off the wall. It is run ONLY ON THE OWNER'S WORD, once, by hand, and by
-- nothing else: no script, no test and no deploy runs this file, and it cannot be undone except from a backup.
-- Accounts, coins, inventories and collections are not touched: only what is on the wall.
--
-- How (after the owner has said so, and after a backup: `npx wrangler d1 export sticker-wall --remote --output …`):
--   npx wrangler d1 execute sticker-wall --remote --file scripts/wipe-wall.sql
-- and in the same sitting raise WALL_EPOCH by one in wrangler.jsonc and `npm run deploy`.
--
-- The statements go together or not at all, so the file holds no BEGIN and no COMMIT: D1 refuses those words and
-- runs a file it is given as one piece. (That it rolls a failed file back whole is what its documentation says; it
-- was not tried here. Try the file on a local copy first: the same command with --local.)
--
-- Why the squares' revisions are raised and not set to zero: pages and data centres keep a square under its number
-- and its revision for a day. A square back at a revision it has already had would be answered with what it held
-- then. Raised by one, every square that ever held a sticker is read anew and found empty.
UPDATE regions SET revision=revision+1;
INSERT INTO world (id,revision) VALUES (1,1) ON CONFLICT(id) DO UPDATE SET revision=revision+1;
DELETE FROM placements;
-- The overview's pictures (worker/overview.js) go with the stickers, and the counter moves so that every page learns
-- of it at its next poll. The next run of the schedule finds the squares changed and looks at them again.
DELETE FROM overview_png;
DELETE FROM overview_tiles;
UPDATE overview_state SET pass=pass+1;
