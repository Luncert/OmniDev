#!/usr/bin/env bash
EVENTS_FILE="$HOME/.omnidev/events.jsonl"
CURSOR_FILE="$HOME/.omnidev/events.cursor"
[ ! -f "$EVENTS_FILE" ] && exit 0
CURRENT=$(wc -l < "$EVENTS_FILE" | tr -d ' ')
LAST=$(cat "$CURSOR_FILE" 2>/dev/null || echo 0)
if [ "$CURRENT" -gt "$LAST" ]; then
  tail -n +"$((LAST + 1))" "$EVENTS_FILE" | while IFS= read -r line; do
    echo "[OmniDev] Process event: $line"
  done
  echo "$CURRENT" > "$CURSOR_FILE"
fi
