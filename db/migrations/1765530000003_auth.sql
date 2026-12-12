-- Up Migration

-- Server-side sessions. The browser only holds a random token in an httpOnly
-- cookie; the database stores its SHA-256 hash, so a leaked table cannot be
-- replayed as cookies. Deleting a row logs that session out immediately.
CREATE TABLE sessions (
  token_hash   text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  user_id      bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  CHECK (expires_at > created_at)
);
CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_expires_idx ON sessions (expires_at);

-- Login attempts, used for rate limiting (per email and per client address).
-- Rows older than a day are pruned by the app; they are not business data.
CREATE TABLE login_attempts (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email     text NOT NULL,
  ip        text NOT NULL,
  succeeded boolean NOT NULL,
  at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX login_attempts_email_idx ON login_attempts (lower(email), at DESC);
CREATE INDEX login_attempts_ip_idx ON login_attempts (ip, at DESC);

-- Down Migration
DROP TABLE login_attempts;
DROP TABLE sessions;
