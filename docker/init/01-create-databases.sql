-- Runs once, the first time the volume is created.
-- Existing volume? Create the missing ones by hand, or run `npm run db:reset`
-- (deletes the volume and every local database).
CREATE DATABASE bonacord_test OWNER bonacord;
CREATE DATABASE bonacord_e2e OWNER bonacord;
CREATE DATABASE bonacord_perf OWNER bonacord;
