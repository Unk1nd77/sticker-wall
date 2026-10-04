-- Housekeeping, no data changes. The limiter drops rows nobody has touched for days (worker/rate-limit.js, rateSweep): found by window start.
CREATE INDEX rate_limits_minute_start ON rate_limits (minute_start);
--> statement-breakpoint
-- Sign-in keeps a limited number of browsers per account and can sign all of them out: found by account.
-- A row with an empty account is a closed session: the browser a saved account was made in has signed out of it.
CREATE INDEX session_links_account ON session_links (account);
