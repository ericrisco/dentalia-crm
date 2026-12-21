#!/bin/sh
# Migrates, fills an empty database with the demo clinic if asked, and starts the app.
set -eu
node dist/migrate.mjs
if [ "${SEED_DEMO:-false}" = "true" ]; then node dist/seed.mjs; fi
# The owner's credentials are only for migrations: the running app never sees them.
unset MIGRATION_DATABASE_URL
exec node server.js
