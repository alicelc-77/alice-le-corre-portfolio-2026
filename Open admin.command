#!/bin/bash
# Double-click to open your portfolio admin on this Mac. Works without internet.
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  for d in /opt/homebrew/bin /usr/local/bin; do [ -x "$d/node" ] && PATH="$d:$PATH"; done
fi
if ! command -v node >/dev/null 2>&1; then
  osascript -e 'display dialog "Node.js is needed to run the admin on your Mac. Install the LTS version from nodejs.org, then double-click “Open admin” again." buttons {"Open nodejs.org"} default button 1' >/dev/null 2>&1
  open "https://nodejs.org/en/download"
  exit 1
fi
if curl -s -o /dev/null http://localhost:4321/__local; then
  open "http://localhost:4321/admin/"; exit 0
fi
echo "Building your site…"
node build.js || { echo "Build failed. See the message above."; read -r -p "Press Enter to close."; exit 1; }
( sleep 1; open "http://localhost:4321/admin/" ) &
node serve.js
