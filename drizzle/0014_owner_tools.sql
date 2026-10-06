-- Owner's tools (admin/, a separate worker on the same database).
-- A blocked account can look at the wall but cannot act. 0: not blocked; otherwise the time (ms) the owner blocked it.
ALTER TABLE accounts ADD COLUMN blocked integer NOT NULL DEFAULT 0;
--> statement-breakpoint
-- The main site as the scheduled check last saw it. One row, id 1: up (1) or down (0), since when, when it was last
-- checked, what the last failed check saw, and which state the owner has been told about (an alert goes out when
-- `notified` differs from `up`, once).
CREATE TABLE site_health (id integer PRIMARY KEY NOT NULL, up integer NOT NULL DEFAULT 1, since integer NOT NULL DEFAULT 0, checked_at integer NOT NULL DEFAULT 0, detail text NOT NULL DEFAULT '', notified integer NOT NULL DEFAULT 1);
--> statement-breakpoint
-- Every time the site was found down: when that started, when it came back (0: still down), what the check saw.
CREATE TABLE site_outages (started_at integer PRIMARY KEY NOT NULL, ended_at integer NOT NULL DEFAULT 0, detail text NOT NULL DEFAULT '');
--> statement-breakpoint
-- Sign-ins to the owner's tools: the SHA-256 of the random token in the owner's cookie and when it stops working.
-- Nothing about players; the key itself is never stored.
CREATE TABLE admin_sessions (id text PRIMARY KEY NOT NULL, expires_at integer NOT NULL);
--> statement-breakpoint
-- The owner's tools find and remove stickers on the wall by catalog sticker; the list of blocked accounts is short.
CREATE INDEX placements_sticker ON placements (sticker_id);
--> statement-breakpoint
CREATE INDEX accounts_blocked ON accounts (blocked) WHERE blocked>0;
