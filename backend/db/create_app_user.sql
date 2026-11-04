-- Create verichat_app, the restricted role the running app connects as.
--
-- verichat_app may read and write rows (SELECT, INSERT, UPDATE, DELETE) and
-- use the id sequences, nothing else: no CREATE, ALTER, DROP or TRUNCATE, and
-- it can't create roles or grant itself more. The account that owns the tables
-- (verichat in docker-compose.yml) is kept for migrations and tests only.
--
-- Run it as the owner, once per database, with the app's password:
--   docker compose exec -T db psql -U verichat -d verichat -v app_password='<password>' < backend/db/create_app_user.sql
-- Safe to re-run: it resets the password and role attributes, reapplies the
-- PUBLIC restrictions below, and grants the required app privileges.
-- Separately granted privileges and role memberships are preserved; rerunning
-- this script does not remove them or restore a strict privilege baseline.

\set ON_ERROR_STOP on

SELECT 'CREATE ROLE verichat_app'
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'verichat_app') \gexec

ALTER ROLE verichat_app WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
    PASSWORD :'app_password';

-- Only roles granted CONNECT may connect, and nobody but the owner may create
-- objects or temporary tables
SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', current_database()) \gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO verichat_app', current_database()) \gexec
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO verichat_app;

-- Row access to the tables that exist now...
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO verichat_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO verichat_app;

-- ...and to every table later migrations create, as long as the owner runs them
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO verichat_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO verichat_app;
