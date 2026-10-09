-- What a paste reads of the wall (worker/index.js, sight). Two indexes, no data changes, nothing a player sees.
-- Both begin with the wall square a sticker's centre is in: regionOf of public/rules.js written in SQL, the text the
-- worker's statement and the owner's tools (admin/tools.js) spell the same way. An index on an expression serves only
-- a query that writes the expression as it is written here.
-- The stickers that stand, by square and place: a paste reads every one of them within its reach, and with this
-- index the database looks only at those of the squares the paste guards, not at every sticker of a strip of the
-- wall from top to bottom and not at the destroyed ones lying among them.
CREATE INDEX placements_standing ON placements (min(31,max(0,CAST(y/1000 AS INTEGER)))*32+min(31,max(0,CAST(x/1000 AS INTEGER))),x,y) WHERE hp>0;
--> statement-breakpoint
-- The destroyed stickers, by square and from the freshest down: a paste reads a fixed number of the freshest of each
-- square it guards, and with this index the database stops there, however many have been piled up in the square.
CREATE INDEX placements_fallen ON placements (min(31,max(0,CAST(y/1000 AS INTEGER)))*32+min(31,max(0,CAST(x/1000 AS INTEGER))),layer) WHERE hp<=0;
