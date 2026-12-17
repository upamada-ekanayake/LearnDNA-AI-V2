@echo off
setlocal EnableExtensions
rem LearnDNA AI V2 launcher (Windows). Usage: START_LEARNDNA.bat [rules]
rem Starts backend (8765) and frontend (3000) in their own windows, checks health, opens the browser.
rem BACKEND_PORT and FRONTEND_PORT may be preset to override the defaults (for testing). It never kills processes. To stop, close the two windows it opens.

set "ROOT=%~dp0"
set "PY=%ROOT%backend\.venv-clean\Scripts\python.exe"
if not defined BACKEND_PORT set "BACKEND_PORT=8765"
if not defined FRONTEND_PORT set "FRONTEND_PORT=3000"
set "API_URL=http://localhost:%BACKEND_PORT%"
set "APP_URL=http://localhost:%FRONTEND_PORT%"

if /I "%~1"=="rules" (
  set "LLM_MODE=rules_only"
  echo LLM_MODE forced to rules_only for this run.
) else (
  echo LLM_MODE taken from backend\.env.
)

echo.
echo [1/5] Checking prerequisites
if not exist "%PY%" (
  echo ERROR: backend\.venv-clean\Scripts\python.exe not found.
  echo   Create it with: python -m venv backend\.venv-clean
  echo   Then: backend\.venv-clean\Scripts\python.exe -m pip install -r backend\requirements.txt
  goto :fail
)
if not exist "%ROOT%frontend\node_modules" (
  echo ERROR: frontend\node_modules not found. Run in frontend: npm.cmd install
  goto :fail
)
where npm.cmd >nul 2>nul
if errorlevel 1 (
  echo ERROR: npm.cmd not found on PATH. Install Node.js.
  goto :fail
)
where curl.exe >nul 2>nul
if errorlevel 1 (
  echo ERROR: curl.exe not found. It ships with Windows 10 and later.
  goto :fail
)
if not exist "%ROOT%backend\.env" (
  echo NOTE: backend\.env not found. Built-in settings apply, so the app runs in rules_only mode.
)

echo [2/5] Checking the production build
if not exist "%ROOT%frontend\.next\BUILD_ID" (
  echo No production build in frontend\.next. Building with NEXT_PUBLIC_API_BASE_URL=%API_URL%
  pushd "%ROOT%frontend"
  set "NEXT_PUBLIC_API_BASE_URL=%API_URL%"
  call npm.cmd run build
  set "BUILD_RC=%ERRORLEVEL%"
  popd
  if not "%BUILD_RC%"=="0" (
    echo ERROR: frontend build failed.
    goto :fail
  )
) else (
  echo Build found.
)

echo [3/5] Checking ports
set "START_BACKEND=1"
set "START_FRONTEND=1"
call :portpid %BACKEND_PORT% BPID
if defined BPID (
  set "START_BACKEND=0"
  echo Port %BACKEND_PORT% is already in use by PID %BPID%. Not starting the backend and not touching that process.
)
call :portpid %FRONTEND_PORT% FPID
if defined FPID (
  set "START_FRONTEND=0"
  echo Port %FRONTEND_PORT% is already in use by PID %FPID%. Not starting the frontend and not touching that process.
)

echo [4/5] Starting services
if "%START_BACKEND%"=="1" (
  start "LearnDNA backend" /D "%ROOT%backend" cmd /k ""%PY%" -m uvicorn app.main:app --port %BACKEND_PORT%"
  echo Started backend window "LearnDNA backend".
)
if "%START_FRONTEND%"=="1" (
  start "LearnDNA frontend" /D "%ROOT%frontend" cmd /k "npm.cmd run start -- -p %FRONTEND_PORT%"
  echo Started frontend window "LearnDNA frontend".
)

echo [5/5] Waiting for health, up to 60 seconds each
call :wait "%API_URL%/api/v1/health" "backend health"
if errorlevel 1 goto :fail
call :wait "%APP_URL%" "frontend"
if errorlevel 1 goto :fail

echo.
echo LearnDNA AI is running.
echo   Demo URL:  %APP_URL%
echo   API health: %API_URL%/api/v1/health
echo   To stop: close the "LearnDNA backend" and "LearnDNA frontend" windows.
start "" "%APP_URL%"
endlocal
exit /b 0

:portpid
rem %1 = port, %2 = variable name that receives the PID listening on it (unset if free)
set "%~2="
for /f "tokens=5" %%P in ('netstat -ano -p tcp ^| findstr /R /C:":%~1 .*LISTENING"') do set "%~2=%%P"
exit /b 0

:wait
rem %1 = url, %2 = label. Polls once per second for 60 seconds.
set /a TRIES=0
:waitloop
curl.exe -fs -o NUL --max-time 3 %1
if not errorlevel 1 (
  echo OK: %~2 answered at %~1
  exit /b 0
)
set /a TRIES+=1
if %TRIES% GEQ 60 (
  echo ERROR: %~2 did not answer at %~1 within 60 seconds. Check its window for errors.
  exit /b 1
)
timeout /t 1 /nobreak >nul
goto :waitloop

:fail
echo.
echo Launcher stopped. Nothing was killed.
endlocal
exit /b 1