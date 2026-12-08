@echo off
REM ---------------------------------------------------------------------------
REM Standalone backend launcher for API debugging (no Electron, no Vite).
REM
REM Port: defaults to 52781 on purpose, so it never clashes with the app's own
REM backend (51701). To make the Studio UI talk to THIS process, open
REM   æn -> Ô° -> Ô„  and set 52781, then restart the app.
REM
REM Pass a port as the first argument to override:  run-stage-lazy.cmd 52800
REM ---------------------------------------------------------------------------
setlocal
cd /d E:\CosyVoice3\studio\backend-stage
set PYTHONPATH=E:\CosyVoice3\studio\backend-stage\site-packages
set PYTHONNOUSERSITE=1
set COSYVOICE_LAZY=1
set COSYVOICE_PORT=52781
if not "%~1"=="" set COSYVOICE_PORT=%~1
set COSYVOICE_USER_DIR=E:\CosyVoice3\studio\data
set COSYVOICE_VOICE_DIR=E:\CosyVoice3\studio\resources\voices
echo [stage] python=%CD%\python\python.exe  port=%COSYVOICE_PORT%
python\python.exe server\app.py
