@echo off
chcp 65001 >nul
cd /d "%~dp0"
REM 汪汪出牌 3D（原組名：汪汪 UNO）一鍵啟動：預設 5122 埠，被佔用時改用 5142
if not defined WOOF_PORT (
  set "WOOF_PORT=5122"
  netstat -ano | findstr /r /c:":5122 .*LISTENING" >nul && set "WOOF_PORT=5142"
)
set "PY=python"
if exist ".venv\Scripts\python.exe" set "PY=.venv\Scripts\python.exe"
"%PY%" -c "import flask" 2>nul || (
  echo 第一次執行：建立虛擬環境並安裝 Flask…
  py -3 -m venv .venv 2>nul || python -m venv .venv || goto error
  set "PY=.venv\Scripts\python.exe"
  ".venv\Scripts\python.exe" -m pip install -r requirements.txt || goto error
)
echo 請用 Chrome 開啟 http://127.0.0.1:%WOOF_PORT%
if not defined WOOF_NO_BROWSER start "" http://127.0.0.1:%WOOF_PORT%
"%PY%" app.py
exit /b %errorlevel%
:error
echo Python 安裝或套件下載失敗，請確認已安裝 Python 3.10 以上並可連網。
pause
exit /b 1
