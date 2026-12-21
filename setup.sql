-- Run this once in Neon's SQL editor (in your Neon dashboard) before using the app.
-- This creates the table that logs every check you run — this is your
-- "history / trending scams" data source.

CREATE TABLE IF NOT EXISTS checks (
  id UUID PRIMARY KEY,
  type TEXT NOT NULL,
  final_score INT NOT NULL,
  disagreement BOOLEAN NOT NULL,
  gemini_score INT NOT NULL,
  claude_score INT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
