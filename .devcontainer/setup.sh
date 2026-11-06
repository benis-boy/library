#!/usr/bin/env bash
set -euo pipefail

printf '%s\n' 'Installing locked Node dependencies...'
npm ci

printf '%s\n' 'Installing the lockfile-matched Playwright Chromium and Linux dependencies...'
npx playwright install --with-deps chromium

printf '\n%s\n' 'Devcontainer setup complete.'
node --version
npm --version
python3 --version
