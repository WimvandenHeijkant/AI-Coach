-- Routes on the map: what the roads of each recorded activity are like, and routes made by an assistant.
-- The line itself stays here: assistants get descriptions and distances, no coordinates.

-- One recorded activity, laid on OpenStreetMap by the route planner.
CREATE TABLE "RouteAnalyses" (
  source       TEXT NOT NULL,
  "activityId" TEXT NOT NULL,
  version      INTEGER NOT NULL,
  status       TEXT NOT NULL CHECK (status IN ('ok', 'no_track', 'no_map', 'failed')),
  sport        TEXT,
  day          DATE,
  km           NUMERIC,
  known        REAL,                    -- share of the track that was laid on a known road
  sections     JSONB,
  stretches    JSONB,                   -- clear stretches, with their line every ~100 m
  line         JSONB,                   -- [[lat, lon, metres], ...] every ~100 m
  "analyzedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (source, "activityId")
);
CREATE INDEX ON "RouteAnalyses" (sport, day);

-- A route an assistant made, and its way to Garmin as a course.
CREATE TABLE "PlannedRoutes" (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        TEXT NOT NULL,
  sport       TEXT NOT NULL CHECK (sport IN ('running', 'cycling')),
  surface     TEXT,
  km          NUMERIC NOT NULL,
  "climbM"    NUMERIC,
  line        JSONB NOT NULL,           -- [[lat, lon, ele], ...]
  sections    JSONB NOT NULL,
  stretches   JSONB,
  plan        JSONB,                    -- how it was asked: the stretches, from an activity, the workout
  fit         JSONB,
  status      TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'waiting', 'sending', 'in_garmin', 'failed', 'removing', 'removed')),
  "courseId"  BIGINT,
  problem     TEXT,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ON "PlannedRoutes" (status) WHERE status IN ('waiting', 'sending', 'removing');
