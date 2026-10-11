-- The overview: the wall from far away as pictures the server draws itself (worker/overview.js). Three new tables
-- and nothing else: no table a player's data lies in is touched, and the game runs the same on a database that has
-- not had this migration (the pages are then told there are no pictures).
-- One row for each of the 64 pictures whose part of the wall has ever been touched.
-- sig: the sum of the revisions of the squares it is drawn from, as read with its stickers; another sum now means it
-- is out of date. v: the number its address carries, new with every new picture. w: world.revision it was last
-- checked at. crc: the CRC-32 of its pixels, so a redraw that came out the same is not written again. mark: the mark
-- it was drawn under (the atlas, the way of drawing, the wall's epoch). drawn_at: when it was last drawn or checked.
-- bytes: the size of the PNG; 0 for a part of the wall where nothing shows, which has no picture.
CREATE TABLE overview_tiles (id integer PRIMARY KEY NOT NULL, sig integer NOT NULL, v integer NOT NULL, w integer NOT NULL, crc integer NOT NULL DEFAULT 0, mark text NOT NULL, drawn_at integer NOT NULL, bytes integer NOT NULL DEFAULT 0);
--> statement-breakpoint
-- The pictures themselves, apart from the rows above, which are read every minute: a PNG as base64 text (the
-- database gives a BLOB back as a list of numbers), a megabyte at the very most.
CREATE TABLE overview_png (id integer PRIMARY KEY NOT NULL, png text NOT NULL);
--> statement-breakpoint
-- One row (id 1), made by the first run. pass: moves with every change of the list of pictures; the pages' poll
-- rereads the list only then. started_at: when the last run began, which is also the lock that keeps two runs from
-- drawing at once. mark: the mark the pictures are offered under; empty until a run has seen the whole wall, and
-- again after ten minutes without a run.
CREATE TABLE overview_state (id integer PRIMARY KEY NOT NULL, pass integer NOT NULL DEFAULT 0, started_at integer NOT NULL DEFAULT 0, mark text NOT NULL DEFAULT '');
