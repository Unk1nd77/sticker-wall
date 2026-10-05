-- The charge: a free common sticker every ten minutes, counted from charge_at. The day's scores for the list of the
-- day: stickers destroyed and stickers placed since the start of score_day.
ALTER TABLE accounts ADD COLUMN charge_at integer NOT NULL DEFAULT 0;
ALTER TABLE accounts ADD COLUMN score_day text NOT NULL DEFAULT '';
ALTER TABLE accounts ADD COLUMN kills_today integer NOT NULL DEFAULT 0;
ALTER TABLE accounts ADD COLUMN placed_today integer NOT NULL DEFAULT 0;
CREATE INDEX accounts_score_day ON accounts (score_day);
