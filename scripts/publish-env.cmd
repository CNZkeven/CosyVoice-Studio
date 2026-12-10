@echo off
REM ---------------------------------------------------------------------------
REM Publish the GPU inference env archive to ModelScope so the app can fetch it
REM from inside the first-run wizard (2.3 GB, too big for a GitHub release file).
REM
REM One-time setup:
REM   1. Create the repo on modelscope.cn:  "创建模型" -> owner 填你的用户名,
REM      名称填 cosyvoice-studio-env, 可见性选 公开. 里面不需要任何权重文件.
REM   2. 拿到 access token: https://modelscope.cn/my/myaccesstoken
REM   3. modelscope login --token ^<你的 token^>   (或设环境变量 MODELSCOPE_API_TOKEN)
REM
REM Then, from the studio folder:
REM   scripts\publish-env.cmd                       # 用默认 repo 和默认包名
REM   scripts\publish-env.cmd 0.3.36                # 换个版本号
REM
REM The app looks for the archive by exact name (COSYVOICE_ENV_ARCHIVE), so the
REM name in the repo must stay CosyVoice_Env_GPU.7z.
REM ---------------------------------------------------------------------------
setlocal
set REPO=yuukisnow/cosyvoice-studio-env
REM The app fetches the archive by this exact name, so the remote name is fixed
REM no matter which local build we upload.
set ARCHIVE=CosyVoice_Env_GPU.7z
set VER=%~1
if "%VER%"=="" set VER=0.3.41
set SRC=%~dp0..\release\CosyVoice_Env_GPU_%VER%_Beta.7z

if not exist "%SRC%" (
  echo [publish] missing archive: %SRC%
  echo [publish] build it first:  powershell -File build-env.ps1 -Kind gpu
  exit /b 1
)

echo [publish] %SRC%  -^>  %REPO%/%ARCHIVE%
REM modelscope-hub 0.4.6+: upload takes positional args (repo_id local path_in_repo)
modelscope upload %REPO% "%SRC%" "%ARCHIVE%" --commit-message "CosyVoice Studio env %VER%"
if errorlevel 1 (
  echo [publish] upload failed. 先确认已 modelscope login --token ^<token^>
  exit /b 1
)

echo [publish] done. 验证:
echo   curl "https://modelscope.cn/api/v1/models/%REPO%/repo/files?Revision=master^&Root="
endlocal
