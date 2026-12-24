#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
if [[ -e .env || -L .env ]]; then
  echo 'Existing .env preserved. Edit it locally and run npm run check:access.'
  exit 1
fi
umask 077
set -C
read -r -s -p 'TUM Moodle Web Services token (hidden): ' token
echo
if [[ ! "$token" =~ ^[a-zA-Z0-9._~-]+$ ]]; then
  echo 'Unexpected token format. No file created.'
  exit 1
fi
printf 'MOODLE_URL=https://www.moodle.tum.de/\nMOODLE_TOKEN=%s\n' "$token" > .env
unset token
npm run check:access
