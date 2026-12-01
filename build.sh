#!/usr/bin/env bash
# Roam Depot runs this on ubuntu-24.04 before looking for extension.js.
set -euo pipefail
cd "$(dirname "$0")/source"
npm ci --no-audit --no-fund
node scripts/build.mjs audio
cp dist/audio/extension.js dist/audio/extension.css ..
