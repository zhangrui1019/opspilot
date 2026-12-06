-- Runs once on an empty Postgres data directory.
-- The app connects as opspilot_app (non-superuser) so RLS is enforced.
CREATE ROLE opspilot_app LOGIN PASSWORD 'opspilot_app';

GRANT CONNECT ON DATABASE opspilot TO opspilot_app;
GRANT USAGE, CREATE ON SCHEMA public TO opspilot_app;

-- App creates its own tables, but these defaults cover future migrations.
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO opspilot_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO opspilot_app;
