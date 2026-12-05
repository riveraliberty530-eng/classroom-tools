-- ClassKit usage statistics (Cloudflare D1 / SQLite).
-- One row per anonymous event. No names, class lists, audio or IP addresses are stored.
CREATE TABLE IF NOT EXISTS events (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  ts      INTEGER NOT NULL,  -- server time, ms since epoch
  day     TEXT    NOT NULL,  -- YYYY-MM-DD in the dashboard's time zone (TZ_OFFSET_HOURS)
  aid     TEXT    NOT NULL,  -- random ID stored in the visitor's browser (not linked to a person)
  sid     TEXT,              -- random ID per browser tab session
  event   TEXT    NOT NULL,  -- page_view, tool_open, tool_start, tool_complete, mic_ok, mic_error, js_error, active_time, paywall_view, checkout_start, payment_success
  tool    TEXT,              -- tool / page id, e.g. 'timer'
  num     REAL,              -- numeric value (active_time: seconds)
  detail  TEXT,              -- small JSON with extra properties (e.g. mic error code)
  country TEXT,              -- 2-letter country from Cloudflare (coarse; the IP itself is not kept)
  version TEXT,              -- site version
  lang    TEXT               -- 'en' or 'zh'
);
-- "Covering" index: the dashboard's date-range queries read everything they need from the index
-- itself instead of jumping to each table row (~4x faster on 1M events; costs ~40% more disk).
-- It starts with `day`, so it also replaces the old idx_events_day.
CREATE INDEX IF NOT EXISTS idx_events_cover ON events (day, event, aid, sid, tool, num, country, lang, version);
DROP INDEX IF EXISTS idx_events_day;
CREATE INDEX IF NOT EXISTS idx_events_event_day ON events (event, day);
CREATE INDEX IF NOT EXISTS idx_events_aid_day ON events (aid, day);

-- One row per anonymous visitor ID: first and last day seen, and on how many days.
-- Kept up to date when events are saved, so the dashboard does not have to scan all history
-- to tell new visitors from returning ones. Deleted together with old events (~13 months).
CREATE TABLE IF NOT EXISTS visitors (
  aid   TEXT    PRIMARY KEY,
  first TEXT    NOT NULL,  -- YYYY-MM-DD
  last  TEXT    NOT NULL,  -- YYYY-MM-DD
  days  INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_visitors_first ON visitors (first);

-- Feedback and suggestions sent from the website's "Feedback" dialog.
-- email is optional (only if the user wants a reply). The IP address is not stored.
CREATE TABLE IF NOT EXISTS feedback (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  ts      INTEGER NOT NULL,           -- server time, ms since epoch
  kind    TEXT    NOT NULL,           -- 'bug' | 'idea' | 'other'
  message TEXT    NOT NULL,
  email   TEXT,                       -- optional, for replying
  page    TEXT,                       -- tool / page the user was on (if they allowed it)
  info    TEXT,                       -- small JSON: browser, screen size, version, language (if allowed)
  status  TEXT    NOT NULL DEFAULT 'new'  -- 'new' | 'read' | 'done'
);
CREATE INDEX IF NOT EXISTS idx_feedback_status ON feedback (status, ts);

-- Member accounts. Passwords are stored only as scrypt hashes (see auth.mjs).
-- The phone number is optional and NOT verified (no SMS provider connected).
-- (sqlite-db.mjs rebuilds an older users table where phone was NOT NULL.)
CREATE TABLE IF NOT EXISTS users (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at        INTEGER NOT NULL,
  email             TEXT    NOT NULL UNIQUE,   -- lowercase
  phone             TEXT    UNIQUE,            -- optional; normalized: +1XXXXXXXXXX or +86XXXXXXXXXXX
  password_hash     TEXT    NOT NULL,
  plan              TEXT    NOT NULL DEFAULT 'free',  -- 'free' | 'pro' (set by the owner for now)
  pro_until         INTEGER,                          -- ms since epoch; null when never Pro
  last_login_at     INTEGER,                          -- ms since epoch; used for the 12-month inactivity rule
  credits_milli     INTEGER NOT NULL DEFAULT 0,       -- credit balance in 1/1000 credit (0.1 credit = 100); see credits.mjs
  terms_version     TEXT,                             -- version of terms.html + privacy.html agreed to at registration
  terms_accepted_at INTEGER,                          -- ms since epoch, when they ticked "I agree"
  ref_code          TEXT,                             -- this member's invite code (unique index: see sqlite-db.mjs)
  referred_by       INTEGER                           -- id of the member who invited them (null if none)
);

-- Payments (entered by the owner with credits-admin.mjs for now; later by the payment webhook).
-- Kept after the buyer deletes the account, without the link to the account (user_id set to NULL),
-- as a financial record. order_ref is unique, so one payment can never be booked twice.
CREATE TABLE IF NOT EXISTS purchases (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id        INTEGER,                    -- buyer (NULL after the account is deleted)
  ts             INTEGER NOT NULL,
  kind           TEXT    NOT NULL,           -- 'credits' | 'pro'
  usd_cents      INTEGER NOT NULL,           -- amount paid, in US cents
  credits_milli  INTEGER NOT NULL DEFAULT 0, -- credits bought (kind 'credits')
  pro_days       INTEGER NOT NULL DEFAULT 0, -- Pro days bought (kind 'pro')
  order_ref      TEXT    NOT NULL UNIQUE,
  rebate_user_id INTEGER,                    -- inviter who got the rebate (NULL if none / deleted)
  rebate_milli   INTEGER NOT NULL DEFAULT 0, -- rebate given to the inviter, in milli-credits
  reversed_at    INTEGER,                    -- set when the owner reversed it (refund)
  note           TEXT
);
CREATE INDEX IF NOT EXISTS idx_purchases_user ON purchases (user_id);

-- One-time verification codes. Only a salted hash is stored.
CREATE TABLE IF NOT EXISTS account_codes (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  target     TEXT    NOT NULL,  -- email address
  purpose    TEXT    NOT NULL,  -- 'register' | 'reset'
  code_hash  TEXT    NOT NULL,
  salt       TEXT    NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts   INTEGER NOT NULL DEFAULT 0,
  used       INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_codes_target ON account_codes (target, purpose, created_at);

-- Login sessions. Only the SHA-256 hash of the cookie token is stored.
CREATE TABLE IF NOT EXISTS account_sessions (
  token_hash TEXT    PRIMARY KEY,
  user_id    INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON account_sessions (user_id);

-- Credit history: one row per change of a member's balance (amounts in 1/1000 credit).
-- No prompts or images are stored. Deleted together with the account.
CREATE TABLE IF NOT EXISTS credit_ledger (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  ts      INTEGER NOT NULL,  -- ms since epoch
  delta   INTEGER NOT NULL,  -- + added, - spent
  balance INTEGER NOT NULL,  -- balance after this change
  kind    TEXT    NOT NULL,  -- 'grant' | 'spend' | 'refund' | 'remove'  (later: 'purchase')
  note    TEXT               -- short reason, e.g. 'basic text image'
);
CREATE INDEX IF NOT EXISTS idx_ledger_user ON credit_ledger (user_id, id);

-- Charges whose image is still being made. Written in the same transaction as the 'spend' row and
-- removed when the image is delivered or the charge refunded. Rows left after a restart or crash
-- are refunded automatically at start-up (credits.mjs refundInterrupted).
CREATE TABLE IF NOT EXISTS credit_pending (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  milli   INTEGER NOT NULL,
  note    TEXT,
  ts      INTEGER NOT NULL,
  logged  INTEGER NOT NULL DEFAULT 1  -- 1: a 'spend' row was written at hold time (images); 0: not yet (chat)
);

-- Classroom assistant (assistant.mjs). Only Pro members' conversations are kept here ("cloud");
-- free members keep theirs in their own browser. Deleted together with the account.
CREATE TABLE IF NOT EXISTS assistant_conversations (
  id         TEXT    PRIMARY KEY,          -- random
  user_id    INTEGER NOT NULL,
  title      TEXT    NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_conv_user ON assistant_conversations (user_id, updated_at);
CREATE TABLE IF NOT EXISTS assistant_messages (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  conv_id TEXT    NOT NULL,
  role    TEXT    NOT NULL,                -- 'user' | 'assistant'
  content TEXT    NOT NULL,                -- JSON { text, artifacts } (no image data is stored)
  ts      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_msg_conv ON assistant_messages (conv_id, id);
-- Class Points cloud copy (class-points.mjs): Pro members who turned sync on. Contains class lists
-- (students' names) and points, as the page's own JSON. Deleted when the teacher turns sync off or
-- deletes the account. version goes up by one on every save (two computers cannot overwrite each other).
CREATE TABLE IF NOT EXISTS class_points (
  user_id    INTEGER PRIMARY KEY,
  data       TEXT    NOT NULL,             -- JSON { points, rosters }
  version    INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- The teacher's "my class" settings (grade, subject, ...) that the assistant uses. Pro: here.
CREATE TABLE IF NOT EXISTS assistant_profiles (
  user_id    INTEGER PRIMARY KEY,
  data       TEXT    NOT NULL,             -- JSON
  updated_at INTEGER NOT NULL
);
