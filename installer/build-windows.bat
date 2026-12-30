@echo off
rem Builds the Windows installer (setup .exe). Double-click it, or run:
rem   installer\build-windows.bat          asks before installing any build tool
rem   installer\build-windows.bat --yes    doesn't ask
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0.."
set "YES=0"
if /i "%~1"=="--yes" set "YES=1"
set "PATH=%PATH%;%ProgramFiles%\nodejs;%USERPROFILE%\.cargo\bin"
set "VSWHERE=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"

where node >nul 2>nul || call :install "Node.js" OpenJS.NodeJS.LTS || goto :failed
where cargo >nul 2>nul || call :install "Rust" Rustlang.Rustup || goto :failed
call :has_cpp || call :install_cpp || goto :failed

node installer\build.mjs || goto :failed
if "%YES%"=="1" exit /b 0
explorer "%~dp0output"
pause
exit /b 0

:failed
echo.
echo The installer was not built.
if "%YES%"=="0" pause
exit /b 1

:confirm
if "%YES%"=="1" exit /b 0
choice /c YN /m "%~1"
if errorlevel 2 exit /b 1
exit /b 0

:need_winget
where winget >nul 2>nul && exit /b 0
echo %~1 has to be installed first. Get it from %~2
exit /b 1

:install
call :need_winget "%~1" "https://nodejs.org or https://rustup.rs" || exit /b 1
call :confirm "%~1 is needed. Install it now?" || exit /b 1
winget install --id %2 -e --source winget --accept-package-agreements --accept-source-agreements
if errorlevel 1 exit /b 1
exit /b 0

:has_cpp
if not exist "%VSWHERE%" exit /b 1
set "VC="
for /f "usebackq delims=" %%i in (`"%VSWHERE%" -products * -requiresAny -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 Microsoft.VisualStudio.Component.VC.Tools.ARM64 -property installationPath`) do set "VC=%%i"
if defined VC exit /b 0
exit /b 1

:install_cpp
call :need_winget "The Microsoft C++ build tools" "https://visualstudio.microsoft.com/visual-cpp-build-tools" || exit /b 1
call :confirm "The Microsoft C++ build tools are needed, a few GB. Install them now?" || exit /b 1
winget install --id Microsoft.VisualStudio.2022.BuildTools -e --source winget --accept-package-agreements --accept-source-agreements --override "--passive --wait --norestart --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
call :has_cpp && exit /b 0
echo The C++ build tools didn't finish installing. Restart the computer and run this again.
exit /b 1
