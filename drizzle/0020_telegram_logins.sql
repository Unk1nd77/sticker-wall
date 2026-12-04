-- Sign-in through the Telegram bot (worker/telegram-login.js): one row per one-time link the bot gave out. token: the
-- SHA-256 of the random part of the link (the link itself is never kept); user: the Telegram user it was given to;
-- created_at: when; used_at: when the site took it (0: not yet). A link works once and for LOGIN_LIFE_MS; old rows
-- are swept by the schedule.
CREATE TABLE telegram_logins (
 token text PRIMARY KEY NOT NULL,
 user text NOT NULL,
 created_at integer NOT NULL,
 used_at integer NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE INDEX telegram_logins_user ON telegram_logins (user,created_at);
