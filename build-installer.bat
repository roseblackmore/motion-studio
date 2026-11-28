@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is required for this one-time build: https://nodejs.org & pause & exit /b 1)
echo Step 1 of 2: installing parts...
call npm i --loglevel=error || (echo. & echo STEP 1 FAILED. Take a screenshot of this window. & pause & exit /b 1)
echo Step 2 of 2: building the installer...
set CSC_IDENTITY_AUTO_DISCOVERY=false
call npx electron-builder --win -c.win.signAndEditExecutable=false --publish never || (echo. & echo STEP 2 FAILED. Take a screenshot of this window. & pause & exit /b 1)
echo Done. Your installer is in the dist folder.
explorer dist
pause