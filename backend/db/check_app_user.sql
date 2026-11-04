-- Show what verichat_app is allowed to do, then have it try what it shouldn't.
-- Run it AS verichat_app:
--   docker compose exec -T db psql -U verichat_app -d verichat < backend/db/check_app_user.sql
-- Every statement after "Not allowed" should fail.

\echo '== Roles =='
\du

\echo '== Table privileges held by verichat_app =='
SELECT privilege_type, count(*) AS tables
FROM information_schema.role_table_grants
WHERE grantee = 'verichat_app'
GROUP BY privilege_type
ORDER BY privilege_type;

\echo '== Allowed: reading rows =='
SELECT count(*) AS posts FROM core_post;

\echo '== Not allowed: changing the schema or roles =='
CREATE TABLE intruder (id int);
ALTER TABLE core_post ADD COLUMN intruder int;
DROP TABLE core_post;
TRUNCATE core_post;
CREATE ROLE intruder SUPERUSER;
