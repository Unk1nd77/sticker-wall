import { sqliteTable, text, integer, real, index, uniqueIndex, primaryKey } from 'drizzle-orm/sqlite-core';
export const accounts = sqliteTable('accounts', {
 id: text('id').primaryKey(), balance: integer('balance').notNull(), inventory: text('inventory').notNull(), revision: integer('revision').notNull().default(0), migrated: integer('migrated').notNull().default(0), nick: text('nick').notNull().default(''), funnel: integer('funnel').notNull().default(0), createdDay: text('created_day').notNull().default(''),
 // Retention: the UTC day of the last free daily case; coins earned for kills on bountyDay; whether `collected` holds this account's stickers yet.
 dailyDay: text('daily_day').notNull().default(''), bountyDay: text('bounty_day').notNull().default(''), bountyEarned: integer('bounty_earned').notNull().default(0), collectionSeeded: integer('collection_seeded').notNull().default(0), pity: text('pity').notNull().default('{}'), purchased: integer('purchased').notNull().default(0), starter: integer('starter').notNull().default(0), chargeAt: integer('charge_at').notNull().default(0), scoreDay: text('score_day').notNull().default(''), killsToday: integer('kills_today').notNull().default(0), placedToday: integer('placed_today').notNull().default(0),
 // Owner's tools: 0, or the time (ms) the owner blocked this account. A blocked account can look but cannot act.
 // (The migration also keeps a partial index accounts_blocked over the blocked ones.)
 blocked: integer('blocked').notNull().default(0),
 // The player's own avatar (worker/avatar.js). avatar: the number of the picture shown, 0 for the cat. avatarMade: how
 // many pictures the account has ever set; above 0 the avatar is bought, and a new picture takes the next number.
 avatar: integer('avatar').notNull().default(0), avatarMade: integer('avatar_made').notNull().default(0),
 // Tasks of the day, the streak and achievements (worker/quests.js). quests: the account's record of them as JSON,
 // empty until its first action counts in it. questStood: the longest a sticker of the account is known to have stood
 // alive, in milliseconds, written by the paste that destroys it.
 quests: text('quests').notNull().default(''), questStood: integer('quest_stood').notNull().default(0)
});
export const world = sqliteTable('world', {id:integer('id').primaryKey(),revision:integer('revision').notNull().default(0)});
export const regions = sqliteTable('regions', {id:integer('id').primaryKey(),revision:integer('revision').notNull().default(0)});
export const placements = sqliteTable('placements', {
 id:text('id').primaryKey(), stickerId:text('sticker_id').notNull(), owner:text('owner').notNull(), x:real('x').notNull(), y:real('y').notNull(), size:real('size').notNull(), rotation:real('rotation').notNull(), hp:integer('hp').notNull(), maxHp:integer('max_hp').notNull(), shieldUntil:integer('shield_until').notNull(), placedAt:integer('placed_at').notNull(), layer:integer('layer').notNull()
}, (t)=>[index('placements_xy').on(t.x,t.y),index('placements_owner').on(t.owner),index('placements_sticker').on(t.stickerId)]);
// (Migration 0016 also keeps two partial indexes for what a paste reads of the wall, both beginning with the wall
// square of a sticker's centre, an expression: placements_standing over the stickers with HP, by square, x and y, and
// placements_fallen over the destroyed ones, by square and layer. See sight in worker/index.js.)
// (Migration 0017 keeps one more partial index, placements_owner_alive over the stickers with HP, by owner and the
// time they were pasted: the oldest standing sticker of an account is found in one step. See oldestOf in worker/index.js.)
export const actions = sqliteTable('actions',{id:text('id').primaryKey(),owner:text('owner').notNull(),result:text('result').notNull(),applied:integer('applied').notNull().default(0),createdAt:integer('created_at').notNull()});
export const stickerReports = sqliteTable('sticker_reports',{
 id:text('id').primaryKey(),stickerId:text('sticker_id').notNull(),owner:text('owner').notNull(),reason:text('reason').notNull(),createdAt:integer('created_at').notNull()
},(t)=>[index('sticker_reports_sticker').on(t.stickerId)]);
export const rateLimits = sqliteTable('rate_limits',{owner:text('owner').primaryKey(),burstStart:integer('burst_start').notNull(),burstCount:integer('burst_count').notNull(),minuteStart:integer('minute_start').notNull(),minuteCount:integer('minute_count').notNull()},(t)=>[index('rate_limits_minute_start').on(t.minuteStart)]);
// Daily counters of players reaching each step. No per-player rows: who was counted is a bit mask on the account.
export const funnel = sqliteTable('funnel',{day:text('day').notNull(),step:text('step').notNull(),count:integer('count').notNull().default(0)},(t)=>[primaryKey({columns:[t.day,t.step]})]);
// Sign-in. identities: the outside identity (provider + its stable subject id) that owns an account; no email, name or picture.
export const identities = sqliteTable('identities',{provider:text('provider').notNull(),subject:text('subject').notNull(),account:text('account').notNull(),linkedAt:integer('linked_at').notNull()},(t)=>[primaryKey({columns:[t.provider,t.subject]}),uniqueIndex('identities_account').on(t.provider,t.account)]);
// A signed-in browser session pointing at an account that is not its own guest account. An empty account: a closed session.
export const sessionLinks = sqliteTable('session_links',{session:text('session').primaryKey(),account:text('account').notNull(),since:integer('since').notNull()},(t)=>[index('session_links_account').on(t.account)]);
// One-time sign-in links the Telegram bot gave out: the SHA-256 of the link's secret, whose Telegram user, when; used_at 0 until the site takes it.
export const telegramLogins = sqliteTable('telegram_logins',{token:text('token').primaryKey(),user:text('user').notNull(),createdAt:integer('created_at').notNull(),usedAt:integer('used_at').notNull().default(0)},(t)=>[index('telegram_logins_user').on(t.user,t.createdAt)]);
// Every sticker an account has ever obtained: collection progress survives using the last copy.
export const collected = sqliteTable('collected',{account:text('account').notNull(),stickerId:text('sticker_id').notNull(),firstAt:integer('first_at').notNull()},(t)=>[primaryKey({columns:[t.account,t.stickerId]})]);
// Owner's tools (admin/). siteHealth: the main site as the scheduled check last saw it, one row (id 1); notified is the state the owner was last told about.
export const siteHealth = sqliteTable('site_health',{id:integer('id').primaryKey(),up:integer('up').notNull().default(1),since:integer('since').notNull().default(0),checkedAt:integer('checked_at').notNull().default(0),detail:text('detail').notNull().default(''),notified:integer('notified').notNull().default(1)});
// Every time the site was found down: from when, until when (0: still down), what the check saw.
export const siteOutages = sqliteTable('site_outages',{startedAt:integer('started_at').primaryKey(),endedAt:integer('ended_at').notNull().default(0),detail:text('detail').notNull().default('')});
// Sign-ins to the owner's tools: the SHA-256 of the random token in the owner's cookie. Nothing about players.
export const adminSessions = sqliteTable('admin_sessions',{id:text('id').primaryKey(),expiresAt:integer('expires_at').notNull()});
// The avatar of an account that shows its own picture: the colours of its 32 by 32 points as base64, under the number the pages ask for it by.
export const avatars = sqliteTable('avatars',{account:text('account').primaryKey(),revision:integer('revision').notNull(),pixels:text('pixels').notNull()});
// The overview (worker/overview.js): the wall from far away as 64 pictures the server draws on its schedule.
// overviewTiles: one row per picture whose part of the wall was ever touched: sig is the sum of its squares' revisions when drawn, v the number in its address, w world.revision at its last check, crc of its pixels, the mark it was drawn under; bytes 0 means nothing shows there and no picture is kept.
export const overviewTiles = sqliteTable('overview_tiles',{id:integer('id').primaryKey(),sig:integer('sig').notNull(),v:integer('v').notNull(),w:integer('w').notNull(),crc:integer('crc').notNull().default(0),mark:text('mark').notNull(),drawnAt:integer('drawn_at').notNull(),bytes:integer('bytes').notNull().default(0)});
// The pictures: a PNG as base64 text, apart from the rows that are read every minute.
export const overviewPng = sqliteTable('overview_png',{id:integer('id').primaryKey(),png:text('png').notNull()});
// One row (id 1): pass moves with every change of the list of pictures, startedAt is the last run's start and its lock, mark is what the pictures are offered under (empty: not offered).
export const overviewState = sqliteTable('overview_state',{id:integer('id').primaryKey(),pass:integer('pass').notNull().default(0),startedAt:integer('started_at').notNull().default(0),mark:text('mark').notNull().default('')});
// Payments (worker/pay.js, migration 0019): coins bought with money, one row per payment asked of the provider, never
// swept. invId is the provider's number of it; amount the price as a text with two decimals; status pending, paid,
// failed or refunded; token the mark of the batch that credited the account, so that two notices credit once.
export const payments = sqliteTable('payments',{invId:integer('inv_id').primaryKey({autoIncrement:true}),account:text('account').notNull(),pack:text('pack').notNull(),coins:integer('coins').notNull(),amount:text('amount').notNull(),currency:text('currency').notNull().default('RUB'),provider:text('provider').notNull().default('robokassa'),status:text('status').notNull().default('pending'),token:text('token').notNull().default(''),detail:text('detail').notNull().default(''),createdAt:integer('created_at').notNull(),paidAt:integer('paid_at').notNull().default(0)},(t)=>[index('payments_account').on(t.account,t.createdAt),index('payments_status').on(t.status,t.createdAt)]);
