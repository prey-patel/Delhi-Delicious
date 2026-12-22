@echo off
setlocal
cd /d "%~dp0"
if not exist "node_modules\next\dist\bin\next" (
  echo Next.js is missing. Run npm install in this project folder first.
  pause
  exit /b 1
)
where node.exe >nul 2>nul
if errorlevel 1 set "PATH=%APPDATA%\fnm\aliases\default;%PATH%"
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Node.js could not be found. Open the project in your usual Node.js terminal.
  pause
  exit /b 1
)
echo Keep this window open while using Delhi Delicious Admin.
echo Press Ctrl+C to stop the preview.
node scripts\preview-delhi.cjs --admin
if errorlevel 1 pause

