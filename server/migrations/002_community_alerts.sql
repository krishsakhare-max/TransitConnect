CREATE TABLE IF NOT EXISTS community_alert_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  city_id text NOT NULL CHECK (city_id IN ('bangalore', 'ahmedabad')),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  location_key text NOT NULL,
  location_name text NOT NULL,
  line_name text NOT NULL,
  severity text NOT NULL CHECK (severity IN ('high', 'medium', 'low')),
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS community_alert_reports_user_loc_key
  ON community_alert_reports (city_id, location_key, user_id);

CREATE INDEX IF NOT EXISTS community_alert_reports_city_loc_idx
  ON community_alert_reports (city_id, location_key, created_at DESC);
