-- Lets the action log be trimmed by age without scanning the whole table.
CREATE INDEX IF NOT EXISTS actions_created_at ON actions (created_at);
