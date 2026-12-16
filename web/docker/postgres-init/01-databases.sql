-- Runs once, the first time the container initialises its data directory.
-- `npm run db:reset` deletes the volume, so this runs again.

-- A separate database for the automated test suite, so running tests never touches the
-- data you are developing against (BD12: the contract suite runs against real Postgres).
CREATE DATABASE continuum_test OWNER continuum;

-- Row-level security is bypassed by superusers and by the table owner unless FORCE is set.
-- The application connects as this non-superuser role so that local behaviour matches
-- production, where the policies must actually hold (BD5, B1.3, B8.2).
CREATE ROLE continuum_app WITH LOGIN PASSWORD 'continuum_app';
GRANT CONNECT ON DATABASE continuum_dev TO continuum_app;
GRANT CONNECT ON DATABASE continuum_test TO continuum_app;
