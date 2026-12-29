@echo off
setlocal
set "ENTRY=%~dp0bin\jnotes2pdf.cjs"

where node >nul 2>nul
if not errorlevel 1 (
  node "%ENTRY%" %*
  exit /b %errorlevel%
)

if defined JNOTES2PDF_ELECTRON (
  if exist "%JNOTES2PDF_ELECTRON%" (
    set "ELECTRON_RUN_AS_NODE=1"
    "%JNOTES2PDF_ELECTRON%" "%ENTRY%" %*
    exit /b %errorlevel%
  )
)

echo [!] Node.js not found.
echo     Install Node.js 18+ or set JNOTES2PDF_ELECTRON to an Electron executable.
exit /b 1
