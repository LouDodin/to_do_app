#!/bin/bash
# Run by the LaunchAgent every hour (8 Dec 2026, Lou: no waking the Mac at night; run when it is
# awake and on the charger). It does two things:
#  1. writes ~/GitHub/phd-nightly/power.txt (time, AC or battery), which the Claude scheduled tasks
#     read before doing anything: they run only when the Mac is awake and charging;
#  2. runs the bibliography scan + sync once a day, on the charger, after the literature watch.
DIR="$(cd "$(dirname "$0")" && pwd)"
STATE="$HOME/GitHub/phd-nightly"
mkdir -p "$STATE"
SRC=$(pmset -g batt | head -1 | grep -o "'.*'" | tr -d "'")
echo "$(date '+%Y-%m-%dT%H:%M:%S%z') ${SRC:-unknown}" > "$STATE/power.txt"
[ "$SRC" = "AC Power" ] || exit 0
LAST="$STATE/bibliography-sync-last.txt"
WATCH="$STATE/literature-done.txt"   # written by the literature watch when it finishes
# Once a day; earlier than that only when the literature watch has produced something new.
if [ -f "$LAST" ] && [ -z "$(find "$LAST" -mmin +1200)" ] && { [ ! -f "$WATCH" ] || [ "$WATCH" -ot "$LAST" ]; }; then exit 0; fi
cd "$DIR" && /usr/bin/python3 biblio_scan.py --no-pdfs; /usr/bin/python3 biblio_sync.py && date '+%Y-%m-%dT%H:%M:%S%z' > "$LAST"
