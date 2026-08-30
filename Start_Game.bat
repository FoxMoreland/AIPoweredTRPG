@echo off
setlocal EnableExtensions
title AI Powered Narrative Game Template

cd /d "%~dp0"

if not defined AIPOWERED_TRPG_WEB_PORT set "AIPOWERED_TRPG_WEB_PORT=5173"
if not defined AIPOWERED_TRPG_SERVER_PORT set "AIPOWERED_TRPG_SERVER_PORT=3001"
set "PORT=%AIPOWERED_TRPG_SERVER_PORT%"
set "GAME_URL=http://127.0.0.1:%AIPOWERED_TRPG_WEB_PORT%/"
set "HEALTH_URL=http://127.0.0.1:%AIPOWERED_TRPG_WEB_PORT%/api/v1/health"

echo.
echo  AI Powered Narrative Game Template
echo  Checking the local runtime...
echo.

where node.exe >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js was not found.
  echo         Install Node.js 22.12 through 24.x, then run this file again.
  pause
  exit /b 1
)

for /f "tokens=1 delims=." %%V in ('node -p "process.versions.node"') do set "NODE_MAJOR=%%V"
if %NODE_MAJOR% LSS 22 (
  echo [ERROR] Node.js is too old. This game needs Node.js 22.12 through 24.x.
  pause
  exit /b 1
)
if %NODE_MAJOR% GEQ 25 (
  echo [ERROR] Node.js is too new. This game needs Node.js 22.12 through 24.x.
  pause
  exit /b 1
)

where pnpm.cmd >nul 2>&1
if errorlevel 1 (
  echo [ERROR] pnpm was not found.
  echo         Run "corepack enable" in a terminal, then run this file again.
  pause
  exit /b 1
)

for /f "tokens=1 delims=." %%V in ('pnpm --version') do set "PNPM_MAJOR=%%V"
if %PNPM_MAJOR% LSS 10 (
  echo [ERROR] pnpm is too old. This game needs pnpm 10 or newer.
  pause
  exit /b 1
)

set "EXISTING_GAME_URL="
for /f %%U in ('powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -Command "$lock='apps/server/.data/.instance.lock.json'; if(Test-Path -LiteralPath $lock){ try { $state=Get-Content -Raw -LiteralPath $lock ^| ConvertFrom-Json; $null=Get-Process -Id $state.pid -ErrorAction Stop; $url='http://127.0.0.1:'+$state.webPort+'/'; $health=$url+'api/v1/health'; $response=Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 $health; if($response.StatusCode -eq 200){Write-Output $url} } catch {} }"') do set "EXISTING_GAME_URL=%%U"
if defined EXISTING_GAME_URL (
  echo The game is already running. Opening the existing game page...
  if /i not "%AIPOWERED_TRPG_NO_OPEN%"=="1" start "" "%EXISTING_GAME_URL%"
  exit /b 0
)

if not exist "node_modules\.modules.yaml" (
  echo Installing project dependencies for the first launch...
  call pnpm install --frozen-lockfile
  if errorlevel 1 (
    echo [ERROR] Dependency installation failed. Check the network and pnpm settings.
    pause
    exit /b 1
  )
)

powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -Command "$ProgressPreference='SilentlyContinue'; try { $web=Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 '%GAME_URL%'; $api=Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 '%HEALTH_URL%'; if($web.StatusCode -eq 200 -and $api.StatusCode -eq 200){exit 0} } catch {}; exit 1" >nul 2>&1
if not errorlevel 1 (
  echo The game is already running. Opening the game page...
  if /i not "%AIPOWERED_TRPG_NO_OPEN%"=="1" start "" "%GAME_URL%"
  exit /b 0
)

for /f %%P in ('powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -Command "$p=%AIPOWERED_TRPG_SERVER_PORT%; while($p -lt 65535){ try { $listener=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,$p); $listener.Start(); $listener.Stop(); Write-Output $p; exit 0 } catch { $p++ } }; exit 1"') do set "AIPOWERED_TRPG_SERVER_PORT=%%P"
for /f %%P in ('powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -Command "$p=%AIPOWERED_TRPG_WEB_PORT%; while($p -lt 65535){ try { $listener=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,$p); $listener.Start(); $listener.Stop(); Write-Output $p; exit 0 } catch { $p++ } }; exit 1"') do set "AIPOWERED_TRPG_WEB_PORT=%%P"
set "PORT=%AIPOWERED_TRPG_SERVER_PORT%"
set "GAME_URL=http://127.0.0.1:%AIPOWERED_TRPG_WEB_PORT%/"
set "HEALTH_URL=http://127.0.0.1:%AIPOWERED_TRPG_WEB_PORT%/api/v1/health"

if /i not "%AIPOWERED_TRPG_NO_OPEN%"=="1" (
  start "" /b powershell.exe -NoLogo -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -Command "$ProgressPreference='SilentlyContinue'; for($i=0;$i -lt 120;$i++){ try { $web=Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 '%GAME_URL%'; $api=Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 '%HEALTH_URL%'; if($web.StatusCode -eq 200 -and $api.StatusCode -eq 200){Start-Process '%GAME_URL%'; exit 0} } catch {}; Start-Sleep -Seconds 1 }; exit 1" >nul 2>&1
)

echo Starting the local game services...
echo Game page: %GAME_URL%
echo Keep this window open while playing. Press Ctrl+C to stop the game.
echo.

call pnpm dev
set "LAUNCH_EXIT=%ERRORLEVEL%"

if not "%LAUNCH_EXIT%"=="0" (
  echo.
  echo [ERROR] The game services stopped with exit code %LAUNCH_EXIT%.
  pause
)

exit /b %LAUNCH_EXIT%
