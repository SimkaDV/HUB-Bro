@echo off
rem Starts HUB BRO (scheduled task "HubBroServer", at computer startup).
rem First starts the data server (data\server\run-data.cmd, port 8791) if it is not running, then the hub itself:
rem it serves the cabinet (web\dist), proxies /avito to Avito and /api to the data server. The data server checks the access key.
rem Where data is: next to the hub (avito folder: avito\data + avito\hub-bro) or inside it (branch gri_version: hub-bro\data).
rem Hub log: server\server.log; data server log: data\server\data.log.
cd /d "%~dp0.."
set "DATA_RUN=%~dp0..\..\data\server\run-data.cmd"
if not exist "%DATA_RUN%" set "DATA_RUN=%~dp0..\data\server\run-data.cmd"
netstat -ano | findstr /R /C:"127.0.0.1:8791 .*LISTENING" >nul
if errorlevel 1 (
  powershell -NoProfile -Command "Start-Process -WindowStyle Hidden -FilePath '%DATA_RUN%'"
  powershell -NoProfile -Command "for ($i=0; $i -lt 20; $i++) { if (Get-NetTCPConnection -LocalPort 8791 -State Listen -ErrorAction SilentlyContinue) { break }; Start-Sleep -Milliseconds 250 }"
)
set PORT=8790
set HOST=127.0.0.1
set DATA_URL=http://127.0.0.1:8791
"C:\Program Files\nodejs\node.exe" server\server.mjs >> "%~dp0server.log" 2>&1
