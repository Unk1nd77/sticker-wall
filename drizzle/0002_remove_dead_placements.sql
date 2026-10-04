-- This migration used to delete every sticker with no HP left. A destroyed sticker now stays on the wall until
-- other stickers hide it completely (see hiddenUnder in public/rules.js), so nothing is deleted here any more.
SELECT 1;
