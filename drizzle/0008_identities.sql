-- Sign-in: which outside identity (Google's stable subject id) owns which account. Nothing else about the person is kept.
-- One identity per account and one account per identity, so a sign-in always leads to exactly one place.
CREATE TABLE identities (provider text NOT NULL, subject text NOT NULL, account text NOT NULL, linked_at integer NOT NULL, PRIMARY KEY (provider, subject));
--> statement-breakpoint
CREATE UNIQUE INDEX identities_account ON identities (provider, account);
--> statement-breakpoint
-- A browser that signed in on another device: its session (the hash of its cookie, which is also its own guest
-- account) points at the account of its identity. Written only after a verified sign-in, removed by signing out.
CREATE TABLE session_links (session text PRIMARY KEY NOT NULL, account text NOT NULL, since integer NOT NULL);
