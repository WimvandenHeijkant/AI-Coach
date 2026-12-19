-- Signed-in browsers. Only a hash of the session token is stored.
CREATE TABLE "Sessions" (
  "tokenHash" TEXT PRIMARY KEY,
  subject     TEXT NOT NULL,
  name        TEXT,
  "expiresAt" TIMESTAMPTZ NOT NULL
);
