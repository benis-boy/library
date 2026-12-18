#!/usr/bin/env bash
set -euo pipefail

printf '%s\n' 'Installing locked Node dependencies...'
npm ci

printf '%s\n' 'Installing the lockfile-matched Playwright Chromium, WebKit and Linux dependencies...'
npx playwright install --with-deps chromium webkit

printf '\n%s\n' 'Devcontainer setup complete.'
node --version
npm --version
python3 --version
