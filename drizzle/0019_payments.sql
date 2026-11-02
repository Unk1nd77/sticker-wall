-- Payments: coins bought with money (worker/pay.js). One row per payment the game asked the provider for, kept for
-- good: the log of answers (actions) is swept after a day, and a provider may repeat its notice for days.
-- inv_id: the payment's number, the one the provider is told (Robokassa's InvId, an integer). account: who is paid.
-- pack: which pack of the price list; coins: what it pays; amount: the price as the provider was told it, a text
-- with two decimals («299.00»); status: pending (asked for), paid (credited), failed (the provider said no),
-- refunded (the owner took it back). token: the mark of the one batch that credited the account, so that two notices
-- of one payment arriving together credit once. detail: what the provider said of it, as JSON.
CREATE TABLE payments (
 inv_id integer PRIMARY KEY AUTOINCREMENT,
 account text NOT NULL,
 pack text NOT NULL,
 coins integer NOT NULL,
 amount text NOT NULL,
 currency text NOT NULL DEFAULT 'RUB',
 provider text NOT NULL DEFAULT 'robokassa',
 status text NOT NULL DEFAULT 'pending',
 token text NOT NULL DEFAULT '',
 detail text NOT NULL DEFAULT '',
 created_at integer NOT NULL,
 paid_at integer NOT NULL DEFAULT 0
);
--> statement-breakpoint
-- A player's own payments, newest first (the window of purchases, the owner's tools).
CREATE INDEX payments_account ON payments (account,created_at);
--> statement-breakpoint
-- The payments still waiting, oldest first: the schedule asks the provider about those that wait too long.
CREATE INDEX payments_status ON payments (status,created_at);
