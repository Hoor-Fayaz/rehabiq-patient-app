@echo off
title RehabIQ Easy Launcher
cd /d "%~dp0"

echo ============================================================
echo   RehabIQ Patient App - One-Click Launcher
echo ============================================================
echo.

echo [1/3] Starting FastAPI Backend on port 8000...
start "RehabIQ Backend (Port 8000)" cmd /k ".venv\Scripts\python.exe -m uvicorn backend.app.main:app --reload --host 0.0.0.0 --port 8000"

echo [2/3] Starting Metro Bundler on port 8081...
start "RehabIQ Metro (Port 8081)" cmd /k "set NODE_OPTIONS=--require ./scripts/node20_styletext_shim.js && npm start"

echo [3/3] Forwarding USB ports (if Android phone is plugged in)...
adb reverse tcp:8081 tcp:8081 >nul 2>&1
adb reverse tcp:8000 tcp:8000 >nul 2>&1

for /f "usebackq tokens=*" %%I in (`powershell -NoProfile -Command "(Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.InterfaceAlias -like '*Wi-Fi*' -or ($_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.InterfaceAlias -notlike '*vEthernet*') } | Select-Object -First 1 -ExpandProperty IPAddress)"`) do set PC_IP=%%I
if "%PC_IP%"=="" set PC_IP=127.0.0.1

echo.
echo ============================================================
echo   READY!
echo   - Open Chrome on your phone (same Wi-Fi) and visit:
echo       http://%PC_IP%:8000/download-apk
echo     to download and install RehabIQ directly.
echo   - Login Server URL: http://%PC_IP%:8000/api/v1
echo     (or http://127.0.0.1:8000/api/v1 if plugged in via USB)
echo   - Login: ayesha.malik@rehabiq.pk / RehabIQ2026!
echo ============================================================
pause
