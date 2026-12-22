-- Run this once in Neon's SQL editor before using the app.
-- Stores every check so you can build a history / trending-scams view later.

CREATE TABLE IF NOT EXISTS checks (
  id UUID PRIMARY KEY,
  type TEXT NOT NULL,
  final_score INT NOT NULL,
  disagreement BOOLEAN NOT NULL,
  gemini_score INT NOT NULL,
  groq_score INT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
