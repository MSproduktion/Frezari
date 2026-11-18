#!/bin/sh
# Frezari starten (Linux / macOS). Beim ersten Start werden die Pakete installiert.
cd "$(dirname "$0")" || exit 1
if [ ! -d node_modules/electron ]; then
  echo "Erster Start: installiere Pakete (einmalig, braucht Internet) ..."
  npm install || { echo "npm install fehlgeschlagen. Ist Node.js installiert? https://nodejs.org"; exit 1; }
fi
# Manche Linux-Systeme (z. B. Ubuntu ab 24.04) verbieten Programmen eigene Namensräume; Electron bräuchte dort eine
# chrome-sandbox, die root gehört. Ist das so und nicht eingerichtet, ohne Chromium-Sandbox starten.
EXTRA=""
if [ ! -u node_modules/electron/dist/chrome-sandbox ]; then
  if [ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null)" = "1" ] ||
     [ "$(cat /proc/sys/kernel/unprivileged_userns_clone 2>/dev/null)" = "0" ]; then EXTRA="--no-sandbox"; fi
fi
exec npx electron . $EXTRA "$@"
