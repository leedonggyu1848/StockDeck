#!/bin/sh
set -eu
cd "$(dirname "$0")"
if [ ! -x node_modules/.bin/vite ]; then
  npm ci
fi
npm run build
exec node scripts/launch.mjs --open
