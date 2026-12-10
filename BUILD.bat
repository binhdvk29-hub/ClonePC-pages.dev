@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================================
echo   Build Clone PC pages.dev - Windows Desktop Portable App
echo ============================================================
where node >nul 2>&1
if errorlevel 1 (
  echo [LOI] Khong tim thay Node.js! Vui long cai Node.js v22+ tro len.
  pause
  exit /b 1
)
node build/build-app.mjs
if errorlevel 1 (
  echo.
  echo [LOI] Build that bai!
  pause
  exit /b 1
)
echo.
pause
