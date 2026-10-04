-- Guarantee counters: for each case price, paid cases opened in a row without a legendary and without a mythic.
ALTER TABLE accounts ADD COLUMN pity text NOT NULL DEFAULT '{}';
