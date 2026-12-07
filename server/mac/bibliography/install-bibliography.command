#!/bin/bash
# Bibliography: installs the nightly scan + sync on this Mac (7 Dec 2026). Double-click it once.
# Every hour, when the Mac is awake (8 Dec 2026): records whether it is charging (for the Claude
# scheduled tasks) and, on the charger, runs biblio_scan.py + biblio_sync.py once a day. Nothing wakes the Mac.
# To remove it: launchctl unload ~/Library/LaunchAgents/com.tasks.bibliography.plist && rm that file.
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
PLIST="$HOME/Library/LaunchAgents/com.tasks.bibliography.plist"
PY=/usr/bin/python3
mkdir -p "$HOME/Library/LaunchAgents"
if [ ! -f "$HOME/vikunja-automation/api_token.txt" ]; then
  echo "No token in ~/vikunja-automation/api_token.txt: the sync needs the same token as the folders automation."
  read -n 1 -s -r -p "Press a key to close"; exit 1
fi
cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.tasks.bibliography</string>
  <key>ProgramArguments</key><array>
    <string>/bin/bash</string><string>$DIR/run-when-charging.sh</string>
  </array>
  <key>StartInterval</key><integer>3600</integer>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>/tmp/tasks_bibliography.log</string>
  <key>StandardErrorPath</key><string>/tmp/tasks_bibliography.log</string>
</dict></plist>
EOF
launchctl unload "$PLIST" 2>/dev/null || true
launchctl load "$PLIST"
echo "Installed: every hour while the Mac is awake (sync once a day, on the charger). First run now (it can take a few minutes the first time)…"
cd "$DIR"
$PY biblio_sync.py --dry-run --enrich 0 && $PY biblio_sync.py
echo
echo "Done. Open the app: Bibliography (in the menu). Log: /tmp/tasks_bibliography.log"
read -n 1 -s -r -p "Press a key to close"
