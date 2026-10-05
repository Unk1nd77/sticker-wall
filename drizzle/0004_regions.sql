-- One version per fixed square of the wall (REGION_SIZE in public/rules.js: 1000 x 1000 units, id = row*32+column) instead of one for the
-- whole world: a placement is checked only against the squares around it. A missing row means version 0.
CREATE TABLE `regions` (
	`id` integer PRIMARY KEY NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL
);
