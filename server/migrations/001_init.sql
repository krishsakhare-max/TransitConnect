CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  name text NOT NULL,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_key ON users (lower(email));

CREATE TABLE carpool_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  city_id text NOT NULL CHECK (city_id IN ('bangalore','ahmedabad')),
  driver_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pickup_node_id text NOT NULL,
  destination_node_id text NOT NULL,
  departure_at timestamptz NOT NULL,
  seats_total int NOT NULL CHECK (seats_total BETWEEN 1 AND 6),
  note text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','cancelled')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX carpool_requests_city_departure_idx
  ON carpool_requests (city_id, departure_at) WHERE status = 'open';
CREATE INDEX carpool_requests_driver_idx ON carpool_requests (driver_id);

CREATE TABLE carpool_acceptances (
  request_id uuid NOT NULL REFERENCES carpool_requests(id) ON DELETE CASCADE,
  rider_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (request_id, rider_id)
);

CREATE TABLE saved_routes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  city_id text NOT NULL CHECK (city_id IN ('bangalore','ahmedabad')),
  label text NOT NULL,
  origin_id text NOT NULL,
  destination_id text NOT NULL,
  preference text NOT NULL,
  observed_crowd text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, city_id, origin_id, destination_id, preference, observed_crowd)
);
CREATE INDEX saved_routes_user_city_idx ON saved_routes (user_id, city_id, last_used_at DESC);
