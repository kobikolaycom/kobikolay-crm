#!/bin/sh
set -eu

if [ "${VERCEL_ENV:-}" = production ]; then
  export DATABASE_URL="${CRM_YENI_DATABASE_URL:?Missing fresh CRM connection}"
  export DIRECT_URL="${CRM_YENI_DATABASE_URL_UNPOOLED:?Missing direct connection}"
fi
npm test
npm run lint -- --max-warnings=0 .
npm run typecheck

# Explicit release-test marker: run the real provider smoke test before this
# deployment's build/migrations. Ordinary future deployments do not depend on
# the public provider's availability or spend any external request budget.
case "${VERCEL_GIT_COMMIT_MESSAGE:-}" in
  *"[discovery-live-check]"*) node --import tsx scripts/test-discovery-live.cjs ;;
esac
npm run build
# Preview environments can point to shared storage. Build them without any database changes.
if [ "${VERCEL_ENV:-}" != production ]; then
  echo "Skipping database migrations outside production."
  exit 0
fi

# All migration clients and the full backup must target the same direct CRM connection.
export DATABASE_URL="$DIRECT_URL"
node scripts/verify-business-migration-backup.cjs
npx --no-install prisma db execute --schema prisma/schema.prisma --file prisma/migrations/20261130_category_logo/migration.sql
node scripts/apply-bulk-schema.cjs
node prisma/migrations/20261130_category_reports/apply.cjs
npx --no-install prisma db execute --schema prisma/schema.prisma --file prisma/migrations/20261130_category_document_numbers/migration.sql
npx --no-install prisma db execute --schema prisma/schema.prisma --file prisma/migrations/20261130_agency_sector/migration.sql
npx --no-install prisma db execute --schema prisma/schema.prisma --file prisma/migrations/20261201_business_workspace/migration.sql
npx --no-install prisma db execute --schema prisma/schema.prisma --file prisma/migrations/20261202_business_identity_lookup/migration.sql
npx --no-install prisma db execute --schema prisma/schema.prisma --file prisma/migrations/20261201_business_discovery/migration.sql
npx --no-install prisma db execute --schema prisma/schema.prisma --file prisma/migrations/20261202_short_business_instagram/migration.sql
npx --no-install prisma db execute --schema prisma/schema.prisma --file prisma/migrations/20261203_category_smtp_assignment/migration.sql
npx --no-install prisma db execute --schema prisma/schema.prisma --file prisma/migrations/20261203_mailing_minute_window/migration.sql
npx --no-install prisma db execute --schema prisma/schema.prisma --file prisma/migrations/20261204_staff_category_scope/migration.sql
npx --no-install prisma db execute --schema prisma/schema.prisma --file prisma/migrations/20261204_shared_category_smtp/migration.sql
npx --no-install prisma db execute --schema prisma/schema.prisma --file prisma/migrations/20261204_activity_notifications/migration.sql
npx --no-install prisma db execute --schema prisma/schema.prisma --file prisma/migrations/20261204_category_mail_brand/migration.sql
node scripts/verify-business-migration-backup.cjs --verify-schema

# Optional, single-use delivery check after schema verification. Disabled by default.
case "${VERCEL_GIT_COMMIT_MESSAGE:-}" in
  *"[daily-report-test:"*)
    node --import tsx scripts/test-daily-report-release.cjs || echo "Daily report test not confirmed. Check the delivery journal."
    ;;
esac

# A release may prime today's approved introduction after the daily cron has run.
case "${VERCEL_GIT_COMMIT_MESSAGE:-}" in
  *"[schedule-agency-intro]"*) node --import tsx scripts/schedule-agency-introduction.cjs ;;
esac

# Operators can re-arm an existing production consumer from a fresh release.
# This call goes only to the active deployment's authenticated recovery path.
case "${VERCEL_GIT_COMMIT_MESSAGE:-}" in
  *"[recover-intro:"*) node scripts/recover-agency-runtime.cjs ;;
esac
