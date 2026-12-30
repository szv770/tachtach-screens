#!/usr/bin/env bash
# Moves this school from the Raspberry Pi to the cloud, from the terminal (SSH). It asks before it switches anything.
#   bash ~/tachtach-screens/deploy/move-to-cloud.sh          copy, compare, ask, switch over, show the cloud on this Pi's TV
#   bash ~/tachtach-screens/deploy/move-to-cloud.sh back     this Pi is the school again, and its TV shows the Pi's own screen
#   bash ~/tachtach-screens/deploy/move-to-cloud.sh screen   only the TV: "screen cloud" or "screen pi"
#   ... --album-photos        also copy the photos of Google albums (can take an hour); without it the cloud pulls the albums from their links
# The work is in move-to-cloud.mjs.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [ "$(id -u)" = 0 ]; then echo "Run this without sudo: it asks for the password itself."; exit 1; fi
if [ ! -O "$DIR/data" ]; then echo "Run this as the user that TachTach runs as."; exit 1; fi
cd "$DIR"
exec node deploy/move-to-cloud.mjs "$@"
