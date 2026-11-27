#!/bin/bash
# Double-click this file in Finder to open the House Guide editor.
# Keep the Terminal window open while you edit; close it (or press Ctrl+C) when done.
cd "$(dirname "$0")" || exit 1
exec python3 tools/editor_server.py
