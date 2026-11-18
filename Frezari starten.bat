@echo off
rem Frezari starten (Windows). Beim ersten Start werden die Pakete installiert.
cd /d "%~dp0"
rem Im if-Block Klammern im Text mit ^ schuetzen, sonst endet der Block zu frueh
if not exist node_modules\electron (
  echo Erster Start: installiere Pakete ^(einmalig, braucht Internet^) ...
  call npm install
  if errorlevel 1 (
    echo npm install fehlgeschlagen. Ist Node.js installiert? https://nodejs.org
    pause
    exit /b 1
  )
)
start "" npx electron .
