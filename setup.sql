 -- TrustLens aggregate analysis log.
-- Session history is held only in browser memory and is NOT stored here.
CREATE TABLE IF NOT EXISTS checks (
  id UUID PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('text', 'image')),
  final_score INT NOT NULL CHECK (final_score BETWEEN 0 AND 100),
  disagreement BOOLEAN NOT NULL DEFAULT FALSE,
  gemini_score INT NOT NULL CHECK (gemini_score BETWEEN 0 AND 100),
  cloudflare_score INT,
  groq_score INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Safe migration for an existing TrustLens table created by an older version.
ALTER TABLE checks ADD COLUMN IF NOT EXISTS cloudflare_score INT;
ALTER TABLE checks ADD COLUMN IF NOT EXISTS groq_score INT;
ALTER TABLE checks ALTER COLUMN groq_score DROP NOT NULL;
