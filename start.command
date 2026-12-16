#!/bin/bash
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Install the LTS version from https://nodejs.org and run this again."
  read -r -p "Press Enter to close."
  exit 1
fi
node scripts/prepare.mjs || { read -r -p "Pipeline could not start. Press Enter to close."; exit 1; }
PIPELINE_OPEN_BROWSER=1 npm start
