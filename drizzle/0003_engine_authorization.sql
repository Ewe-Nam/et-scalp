-- Which desks an authenticated engine may touch.
--
-- Master 03 authenticated the engine and then let it name its own desk. That
-- is two different questions answered by one credential: the token proves the
-- request came from our engine, and nothing more. A desk id in a request body
-- is a claim, and Master 03 treated it as a permission — so any holder of the
-- shared token could update any existing desk's heartbeat, and submit
-- proposals to any bound desk, simply by changing one string.
--
-- This table is the missing half. Authorization is server-side state, granted
-- out of band by the operator, and it is consulted on every engine request
-- that names a desk. An engine with no row here reaches no desk at all, which
-- is the correct default: fail closed.
--
-- It lives in D1 rather than Durable Object storage for the same reason the
-- nonce table does — the Worker has to answer "may this engine reach that
-- desk?" *before* it touches the desk. Asking the Durable Object would mean
-- creating it to find out, which is exactly the thing being prevented.
--
-- It is not a Worker variable or secret because desk ids are operator user
-- ids: putting them in `cloudflare.config.ts` would commit them to git, and
-- making the list a secret would add a required secret that blocks every
-- unrelated deploy until it is set.
CREATE TABLE IF NOT EXISTS `engine_desk_grant` (
	-- The authenticated engine's identity. With a single shared token there is
	-- exactly one identity, `default`, and it is named rather than derived so
	-- the column does not pretend to identify something it cannot. When
	-- per-engine tokens arrive, each token resolves to its own id and this
	-- table needs no change.
	`engine_id` text NOT NULL,
	-- The operator's user id, matching `user.id`. Not a foreign key: D1 does
	-- not enforce them by default, and a grant whose desk was deleted should
	-- fail the lookup rather than the insert.
	`desk_id` text NOT NULL,
	`created_at` integer NOT NULL,
	-- Free-text, for the operator's own benefit when auditing the table later.
	`note` text,
	-- The pair is the key, so granting the same desk twice is idempotent and a
	-- lookup is a primary-key hit rather than a scan.
	PRIMARY KEY (`engine_id`, `desk_id`)
);
--> statement-breakpoint
-- "Which desks may this engine reach?" — the only other query.
CREATE INDEX IF NOT EXISTS `engine_desk_grant_engine_idx` ON `engine_desk_grant` (`engine_id`);
