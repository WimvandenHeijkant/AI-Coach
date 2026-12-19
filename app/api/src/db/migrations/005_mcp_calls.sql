-- What AI assistants asked for: who, when and which question. Never the answer.
CREATE TABLE "McpCalls" (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "calledAt"   TIMESTAMPTZ NOT NULL DEFAULT now(),
  "userName"   TEXT,
  client       TEXT,
  tool         TEXT NOT NULL,
  arguments    JSONB,
  ok           BOOLEAN NOT NULL,
  "durationMs" INTEGER
);
