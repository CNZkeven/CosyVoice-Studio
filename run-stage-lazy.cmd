@echo off
cd /d E:\CosyVoice3\studio\backend-stage
set PYTHONPATH=E:\CosyVoice3\studio\backend-stage\site-packages
set PYTHONNOUSERSITE=1
set COSYVOICE_LAZY=1
set COSYVOICE_PORT=52781
set COSYVOICE_USER_DIR=E:\CosyVoice3\studio\data
set COSYVOICE_VOICE_DIR=E:\CosyVoice3\studio\resources\voices
python\python.exe server\app.py
