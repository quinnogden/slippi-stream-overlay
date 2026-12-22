@echo off
rem Starts the stream app: the dock at http://localhost:5001/dock, every
rem overlay under /o/, the start.gg event and the Slippi folder watch.
rem Double-click it, or pin a shortcut to it. Closing this window stops it.
rem If the app crashes it's started again (app\index.js says which exits are
rem crashes: anything but 0, a normal stop, and 1, a stop that would only
rem happen again). What it printed is kept in app\data\logs.
title Stream app
cd /d "%~dp0app"

if not exist node_modules (
  echo First run: installing dependencies...
  call npm install
)

:run
node index.js
set "code=%errorlevel%"
if "%code%"=="0" goto stopped
if "%code%"=="1" goto stopped
echo.
echo The app crashed (code %code%). Starting it again: the score is saved and
echo the overlays reconnect by themselves.
rem ping, not timeout: timeout stops with an error when there's no keyboard.
ping -n 3 127.0.0.1 >nul
goto run

:stopped
echo.
echo The app has stopped. If it stopped on its own, the reason is above, and in
echo app\data\logs; "node scripts\preflight.js" in app\ checks the whole setup.
pause
