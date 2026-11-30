#!/bin/sh
set -eu

# Vercel previews can share a database with production.
case "${VERCEL_ENV:?Missing Vercel deployment environment}" in
  production)
    npx --no-install prisma db execute --schema prisma/schema.prisma --file "$(dirname "$0")/migration.sql"
    echo "Template migration completed and database postconditions verified."
    ;;
  *)
    echo "Skipping database migration outside the production deployment."
    ;;
esac
