#!/bin/sh
# Serves the app at http://127.0.0.1:8888/ (Spotify requires the loopback IP, not "localhost").
cd "$(dirname "$0")" || exit 1
echo "Wavelength running at http://127.0.0.1:8888/  (Ctrl+C to stop)"
exec python3 -m http.server 8888 --bind 127.0.0.1
