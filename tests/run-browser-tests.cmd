@echo off
chcp 65001 >nul
REM 瀏覽器驗收：以測試模式在背景啟動伺服器（5122 埠），依序用 Chrome、Edge 跑 Playwright
cd /d "%~dp0.."
set "WOOF_TEST=1"
if not defined WOOF_PORT set "WOOF_PORT=5122"
set "WOOF_URL=http://127.0.0.1:%WOOF_PORT%/"
start "woof-test" /min python app.py
ping -n 4 127.0.0.1 >nul
set "RC=0"
set "BROWSER=chrome"
node tests\browser.cjs || set "RC=1"
set "BROWSER=msedge"
node tests\browser.cjs || set "RC=1"
taskkill /fi "WINDOWTITLE eq woof-test*" /t /f >/dev/null 2>nul
exit /b %RC%
