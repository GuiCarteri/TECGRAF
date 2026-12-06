CREATE TABLE draft_versions (
  owner_id TEXT NOT NULL REFERENCES users(id),
  draft_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK(revision > 0),
  mutation_id TEXT NOT NULL,
  document TEXT NOT NULL,
  published INTEGER NOT NULL DEFAULT 0 CHECK(published IN (0,1)),
  saved_at TEXT NOT NULL,
  PRIMARY KEY(owner_id,draft_id,revision),
  UNIQUE(owner_id,draft_id,mutation_id)
);
--> statement-breakpoint
CREATE INDEX draft_publications ON draft_versions(draft_id,revision DESC);
