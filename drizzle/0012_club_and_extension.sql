-- Shield extensions bought for a sticker (each next one costs twice the last), coins an account bought with money
-- (the club opens at a total), the one-time starter pack, and an index for the list of the longest-standing stickers.
ALTER TABLE placements ADD COLUMN extensions integer NOT NULL DEFAULT 0;
ALTER TABLE accounts ADD COLUMN purchased integer NOT NULL DEFAULT 0;
ALTER TABLE accounts ADD COLUMN starter integer NOT NULL DEFAULT 0;
CREATE INDEX placements_placed_at ON placements (placed_at);
