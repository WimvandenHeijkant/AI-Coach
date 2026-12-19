-- What each person chose in the GUI, such as which optional tabs to show.
CREATE TABLE "Preferences" (
  "user"        TEXT PRIMARY KEY,
  "visibleTabs" TEXT[] NOT NULL DEFAULT '{}',
  "updatedAt"   TIMESTAMPTZ NOT NULL DEFAULT now()
);
