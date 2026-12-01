#!/bin/sh
set -eu

if [ "${VERCEL_ENV:-}" = production ]; then
  export DATABASE_URL="${CRM_YENI_DATABASE_URL:?Missing fresh CRM connection}"
  export DIRECT_URL="${CRM_YENI_DATABASE_URL_UNPOOLED:?Missing direct connection}"
fi
# Explicit release-test marker: run the real provider smoke test before this
# deployment's build/migrations. Ordinary future deployments do not depend on
# the public provider's availability or spend any external request budget.
case "${VERCEL_GIT_COMMIT_MESSAGE:-}" in
  *"[discovery-live-check]"*) node --import tsx scripts/test-discovery-live.cjs ;;
esac
npm run build
# The fresh database was provisioned from the fully migrated schema.
if [ -n "${CRM_YENI_DATABASE_URL:-}" ] && [ "${VERCEL_ENV:-}" = production ]; then
  npx --no-install prisma db execute --schema prisma/schema.prisma --file prisma/migrations/20261130_category_logo/migration.sql
  node scripts/apply-bulk-schema.cjs
  node prisma/migrations/20261130_category_reports/apply.cjs
  npx --no-install prisma db execute --schema prisma/schema.prisma --file prisma/migrations/20261130_category_document_numbers/migration.sql
  npx --no-install prisma db execute --schema prisma/schema.prisma --file prisma/migrations/20261130_agency_sector/migration.sql
  npx --no-install prisma db execute --schema prisma/schema.prisma --file prisma/migrations/20261201_business_workspace/migration.sql
  npx --no-install prisma db execute --schema prisma/schema.prisma --file prisma/migrations/20261202_business_identity_lookup/migration.sql
  npx --no-install prisma db execute --schema prisma/schema.prisma --file prisma/migrations/20261201_business_discovery/migration.sql
  npx --no-install prisma db execute --schema prisma/schema.prisma --file prisma/migrations/20261202_short_business_instagram/migration.sql
  exit 0
fi
if [ "${VERCEL_ENV:?Missing Vercel deployment environment}" = production ]; then
  node prisma/migrations/20261130_smtp_accounts/apply.cjs --apply-vercel
fi
sh prisma/migrations/20261130_retire_calendar_templates/deploy.sh
node prisma/migrations/20261130_business_form_types/apply.cjs
node prisma/migrations/20261130_category_reports/apply.cjs
npx --no-install prisma db execute --schema prisma/schema.prisma --file prisma/migrations/20261130_category_document_numbers/migration.sql
npx --no-install prisma db execute --schema prisma/schema.prisma --file prisma/migrations/20261130_agency_sector/migration.sql
npx --no-install prisma db execute --schema prisma/schema.prisma --file prisma/migrations/20261201_business_workspace/migration.sql
npx --no-install prisma db execute --schema prisma/schema.prisma --file prisma/migrations/20261202_business_identity_lookup/migration.sql
npx --no-install prisma db execute --schema prisma/schema.prisma --file prisma/migrations/20261201_business_discovery/migration.sql
npx --no-install prisma db execute --schema prisma/schema.prisma --file prisma/migrations/20261202_short_business_instagram/migration.sql
