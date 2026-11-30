#!/bin/sh
set -eu

npm run build
if [ "${VERCEL_ENV:?Missing Vercel deployment environment}" = production ]; then
  node prisma/migrations/20261130_smtp_accounts/apply.cjs --apply-vercel
fi
sh prisma/migrations/20261130_retire_calendar_templates/deploy.sh
node prisma/migrations/20261130_business_form_types/apply.cjs
node prisma/migrations/20261130_category_reports/apply.cjs
