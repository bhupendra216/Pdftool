CREATE TABLE IF NOT EXISTS reviews (
  id serial PRIMARY KEY,
  name text NOT NULL,
  rating smallint NOT NULL,
  comment text NOT NULL,
  approved boolean NOT NULL DEFAULT false,
  ip_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT reviews_rating_check CHECK (rating BETWEEN 1 AND 5)
);

CREATE INDEX IF NOT EXISTS reviews_approved_created_at_idx
  ON reviews (approved, created_at);
