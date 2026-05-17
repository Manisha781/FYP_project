@echo off
setlocal EnableExtensions

set "ROOT=D:\FinalYearProject"
set "BACKEND=%ROOT%\Backend"
set "PY_API=%BACKEND%\.venv\Scripts\python.exe"
set "PY_PIPE=%BACKEND%\.venvml\Scripts\python.exe"

if not exist "%PY_API%" (
  echo Backend Python not found: %PY_API%
  pause
  exit /b 1
)

if not exist "%PY_PIPE%" (
  echo Pipeline Python not found: %PY_PIPE%
  pause
  exit /b 1
)

set "PIPE_ARGS=--student-cam 1 --teacher-cam 0"
if /I "%~1"=="single" set "PIPE_ARGS=--student-cam 0 --teacher-cam 0"

start "ClassPulse API" /min cmd /c ""%PY_API%" "%BACKEND%\api_server.py""
start "ClassPulse Camera" cmd /c ""%PY_PIPE%" "%BACKEND%\live_emotion_pipeline_tracked.py" %PIPE_ARGS%"

echo Started backend API and camera pipeline.
echo Default: teacher camera 0 + student camera 1.
echo Use: run_classpulse.bat single  for single laptop camera mode.
endlocal
