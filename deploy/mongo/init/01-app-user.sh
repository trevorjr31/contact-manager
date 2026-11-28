#!/bin/bash
# Runs once, on the very first start (empty data volume). Creates the user the app connects as:
# read/write plus index and validator management on the app database only. No access to other
# databases, and no user or server administration.
set -euo pipefail
mongosh --quiet \
  --username "$MONGO_INITDB_ROOT_USERNAME" --password "$MONGO_INITDB_ROOT_PASSWORD" \
  --authenticationDatabase admin "$APP_DB" <<JS
db.createUser({
  user: process.env.APP_USER,
  pwd: process.env.APP_PASSWORD,
  roles: [
    { role: 'readWrite', db: process.env.APP_DB },
    // Migrations create indexes and update collection validators (collMod).
    { role: 'dbAdmin', db: process.env.APP_DB },
  ],
});
print('created app user ' + process.env.APP_USER + ' on ' + process.env.APP_DB);
JS
