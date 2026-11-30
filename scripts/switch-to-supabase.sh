#!/usr/bin/env bash
# One command to move production onto Supabase once Shubh has created it:
#   Vercel → restaurant-ms → Storage → Create Database → Supabase → Mumbai (ap-south-1) → Free → Connect
# That adds POSTGRES_URL (pooled, transaction mode :6543) and POSTGRES_URL_NON_POOLING (direct :5432).
#
# This script then: removes the interim DATABASE_URL (it would take precedence), turns on the DEMO seed,
# redeploys (the Vercel build runs migrations on the direct URL, locks the schema down for Supabase's
# anon/authenticated roles and seeds DEMO data if the database is empty), and checks /api/health.
# No secret values are printed.
set -euo pipefail
cd "$(dirname "$0")/.."
APP_URL="${APP_URL:-https://restaurant-ms-sable.vercel.app}"

envs="$(vercel env ls production 2>/dev/null)"
echo "$envs" | grep -q " POSTGRES_URL " || { echo "POSTGRES_URL is not attached yet. Create the Supabase database in Vercel → Storage first."; exit 1; }
echo "$envs" | grep -q " POSTGRES_URL_NON_POOLING " || { echo "POSTGRES_URL_NON_POOLING missing: reconnect the Supabase integration."; exit 1; }

if echo "$envs" | grep -q " DATABASE_URL "; then
  vercel env rm DATABASE_URL production --yes >/dev/null
  echo "removed the interim DATABASE_URL (the app now uses Supabase's POSTGRES_URL)"
fi
echo "$envs" | grep -q " SEED_DEMO " || { printf '1' | vercel env add SEED_DEMO production >/dev/null; echo "SEED_DEMO=1 set (seed skips if users exist)"; }
echo "$envs" | grep -q " SHOW_DEMO_BANNER " || { printf '1' | vercel env add SHOW_DEMO_BANNER production >/dev/null; }

echo "redeploying production (build migrates + seeds Supabase)…"
vercel deploy --prod --yes >/dev/null || echo "(the CLI can drop its log stream; checking the live site anyway)"

for i in $(seq 1 30); do
  out="$(curl -s -m 20 "$APP_URL/api/health" || true)"
  if echo "$out" | grep -q '"ok":true'; then echo "healthy: $out"; break; fi
  sleep 10
done
echo "$out" | grep -q '"ok":true' || { echo "health check failed: $out"; exit 1; }
echo "Done. Sign in at $APP_URL/login with the demo logins in README.md, then remove SEED_DEMO (optional)."
