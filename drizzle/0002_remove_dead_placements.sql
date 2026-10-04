-- Stickers with no HP left used to stay on the wall forever. They are now removed when they die;
-- this clears the ones left from before.
DELETE FROM placements WHERE hp <= 0;
