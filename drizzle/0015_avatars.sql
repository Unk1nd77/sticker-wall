-- A player's own avatar (worker/avatar.js): a picture of 32 by 32 points, bought once for coins.
-- avatar: the number of the picture the account shows; 0 is the cat everyone starts with. The pages ask for a picture
-- by this number, so a browser may keep it for good: a new picture has a new number.
ALTER TABLE accounts ADD COLUMN avatar integer NOT NULL DEFAULT 0;
--> statement-breakpoint
-- avatar_made: how many pictures the account has ever set. The first is the one paid for, so above 0 the avatar is
-- bought. A new picture takes the next number: none is used twice, also after a return to the cat.
ALTER TABLE accounts ADD COLUMN avatar_made integer NOT NULL DEFAULT 0;
--> statement-breakpoint
-- The picture itself, one row for an account that shows its own: the colours of its points as base64, 4 096
-- characters. Not on the account's row, which is read with every request. A return to the cat removes the row.
CREATE TABLE avatars (account text PRIMARY KEY NOT NULL, revision integer NOT NULL, pixels text NOT NULL);
