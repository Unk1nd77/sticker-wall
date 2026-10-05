-- Daily funnel counters: how many players reached each step on each day. No per-player rows.
CREATE TABLE funnel (day text NOT NULL, step text NOT NULL, count integer NOT NULL DEFAULT 0, PRIMARY KEY (day, step));
--> statement-breakpoint
-- Which steps this account has already been counted for (bit mask, see worker/funnel.js), so nobody is counted twice.
ALTER TABLE accounts ADD COLUMN funnel integer NOT NULL DEFAULT 0;
--> statement-breakpoint
-- UTC day the account was created, 'YYYY-MM-DD'. Empty for accounts older than the funnel.
ALTER TABLE accounts ADD COLUMN created_day text NOT NULL DEFAULT '';
--> statement-breakpoint
-- The funnel follows players who arrive after it exists: older accounts are marked as already counted
-- for the four gameplay steps (verified, first_sticker, nick_changed, returned_next_day).
UPDATE accounts SET funnel=15;
