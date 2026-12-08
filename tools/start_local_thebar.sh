#!/usr/bin/env bash
# Starts TheBar's Orchestrator LOCALLY for generating outreach samples.
#
#   bash tools/start_local_thebar.sh           (from email_outreach/)
#
# - Database: THEBAR_LOCAL_DATABASE_URL from email_outreach/.env (a LOCAL Postgres). The script
#   refuses any non-localhost database, so production data is never touched.
# - First run: creates the database and applies Orchestrator's migrations (which seed the plans).
# - Files: written to email_outreach/data/thebar_local/ instead of the DigitalOcean bucket.
# - Emails (sign-in codes) are printed to the console, never sent.
# - Gemini calls use the real GEMINI_API_KEY from Orchestrator/.env (that's what makes the samples).
# - Listens on 127.0.0.1:3011 only.
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
ORCH="$(cd "$HERE/../Orchestrator" && pwd)"

DB_URL="$(grep -E '^THEBAR_LOCAL_DATABASE_URL=' "$HERE/.env" 2>/dev/null | head -1 | cut -d= -f2- | tr -d '"'"'" || true)"
# Otherwise: the machine's local DATABASE_URL credentials, but in a SEPARATE database
# (thebar_outreach) so the existing local database is never migrated or written to.
if [ -z "$DB_URL" ] && [ -n "${DATABASE_URL:-}" ]; then
  DB_URL="$(echo "$DATABASE_URL" | sed -E 's#/[^/?]+(\?.*)?$#/thebar_outreach\1#')"
fi
if [ -z "$DB_URL" ]; then echo "Set DATABASE_URL (local) or add THEBAR_LOCAL_DATABASE_URL to email_outreach/.env"; exit 1; fi
HOSTPART="$(echo "$DB_URL" | sed -E 's#^[a-z]+://([^@]*@)?([^:/?]+).*#\2#')"
case "$HOSTPART" in localhost|127.0.0.1|::1) ;; *) echo "Refusing: THEBAR_LOCAL_DATABASE_URL must point at localhost (got host $HOSTPART)"; exit 1;; esac

# create the database if it isn't there yet
PSQL="$(ls "/c/Program Files/PostgreSQL"/*/bin/psql.exe 2>/dev/null | sort -V | tail -1 || true)"
DBNAME="$(echo "$DB_URL" | sed -E 's#.*/([^/?]+)(\?.*)?$#\1#')"
ADMIN_URL="$(echo "$DB_URL" | sed -E "s#/${DBNAME}(\?.*)?\$#/postgres#")"
if [ -n "$PSQL" ]; then
  if ! "$PSQL" "$ADMIN_URL" -tAc "SELECT 1 FROM pg_database WHERE datname='${DBNAME}'" | grep -q 1; then
    echo "Creating database ${DBNAME}…"; "$PSQL" "$ADMIN_URL" -c "CREATE DATABASE \"${DBNAME}\""
  fi
fi

cd "$ORCH"
export DATABASE_URL="$DB_URL"
echo "Applying Orchestrator migrations to the local database…"
npx --no-install prisma migrate deploy >/dev/null
echo "Migrations applied."

mkdir -p "$HERE/data/thebar_local/files" "$HERE/data/thebar_local/private"
export HTTP_HOST=127.0.0.1 HTTP_PORT=3011
export LOCAL_STORAGE_DIR="$HERE/data/thebar_local/files" LOCAL_PRIVATE_DIR="$HERE/data/thebar_local/private"
export EMAIL_TRANSPORT=console
echo "Starting the local Orchestrator on http://127.0.0.1:3011 …"
exec node --env-file=.env src/httpServer.js
