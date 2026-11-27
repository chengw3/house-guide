#!/bin/bash
# Runs the in-browser self-tests (guest search + editor) in headless Google Chrome.
# The editor test edits content.json and restores it afterwards.
set -u
cd "$(dirname "$0")/.." || exit 1
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
PORT=8699
LOG=$(mktemp)
PROFILE=$(mktemp -d)
cp site/content/content.json "$PROFILE/content.backup.json"
PORT=$PORT python3 tools/editor_server.py --no-browser >"$LOG" 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null; cmp -s site/content/content.json "$PROFILE/content.backup.json" || cp "$PROFILE/content.backup.json" site/content/content.json; rm -rf "$PROFILE" "$LOG"' EXIT
perl -e 'select(undef,undef,undef,1.5)'
status=0
for t in guest-selftest editor-selftest; do
  before=$(grep -c '__result/' "$LOG")
  "$CHROME" --headless=new --disable-gpu --window-size=1400,1500 \
    --user-data-dir="$PROFILE/$t" "http://127.0.0.1:$PORT/editor/tests/$t.html" >/dev/null 2>&1 &
  CH=$!
  for _ in $(seq 1 150); do   # up to ~75 s
    [ "$(grep -c '__result/' "$LOG")" -gt "$before" ] && break
    perl -e 'select(undef,undef,undef,0.5)'
  done
  kill $CH 2>/dev/null; wait $CH 2>/dev/null
  echo "== $t"
  line=$(grep -o '__result/[^ ]*' "$LOG" | tail -1 | sed 's/__result\///')
  if [ -z "$line" ]; then echo "  no result (timed out)"; status=1; continue; fi
  python3 -c "import sys,urllib.parse,json; d=json.loads(urllib.parse.unquote(sys.argv[1])); [print(f'  {k:32} {v}') for k,v in d.items()]; sys.exit(any(str(v).startswith('FAIL') or k=='exception' for k,v in d.items()))" "$line" || status=1
done
exit $status
