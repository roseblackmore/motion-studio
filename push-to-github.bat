@echo off
cd /d "%~dp0"
where git >nul 2>nul || (
  echo Git is not installed on this PC. Download it from https://git-scm.com/download/win
  pause
  exit /b 1
)
if not exist .git (
  git init
  git branch -M main
  git remote add origin https://github.com/amiralisalavati/motion-studio-1.git
) else (
  git remote set-url origin https://github.com/amiralisalavati/motion-studio-1.git
)
git add .
git commit -m "Update Motion Studio v4.0 (Vanilla JS, Subtitles, Custom Fonts, Audio, Offline)"
git push -u origin main --force
if errorlevel 1 (
  echo.
  echo Push failed! Sign in to GitHub in the popup window and run this file again.
  pause
  exit /b 1
)
echo.
echo Done! Repository updated: https://github.com/amiralisalavati/motion-studio-1
pause
