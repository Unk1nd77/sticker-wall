-- A player's public nickname. Empty means "not named yet": the worker generates one on the first read.
ALTER TABLE accounts ADD COLUMN nick text NOT NULL DEFAULT '';
