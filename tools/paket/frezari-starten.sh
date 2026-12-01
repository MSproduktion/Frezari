#!/bin/sh
# Frezari starten (Linux). Manche Systeme (z. B. Ubuntu ab 24.04) verbieten Programmen eigene Namensräume; Electron
# bräuchte dort eine chrome-sandbox, die root gehört. Ist das so und nicht eingerichtet, ohne Chromium-Sandbox starten.
cd "$(dirname "$0")" || exit 1
EXTRA=""
if [ ! -u chrome-sandbox ]; then
  if [ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null)" = "1" ] ||
     [ "$(cat /proc/sys/kernel/unprivileged_userns_clone 2>/dev/null)" = "0" ]; then EXTRA="--no-sandbox"; fi
fi
exec ./frezari $EXTRA "$@"
