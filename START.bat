@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================================
echo   Clone PC pages.dev - Multi-Clone Super App (Node + CDP)
echo ============================================================
where node >nul 2>&1
if errorlevel 1 (
  echo [LOI] Khong tim thay Node.js! Vui long cai Node.js v22+ tro len.
  pause
  exit /b 1
)
start "" http://127.0.0.1:8787
node src/main.js
if errorlevel 1 (
  echo.
  echo [LOI] Ung dung dung bat ngo. Nhan phim bat ky de thoat...
  pause
)
