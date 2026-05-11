@echo off
cd /d "%~dp0"
where python >nul 2>nul
if %errorlevel% neq 0 (
  echo No se encontro Python instalado.
  echo Puedes abrir index.html directamente, pero para instalar como app es mejor usar servidor local o subir a Vercel.
  pause
  exit /b
)
start http://localhost:8088
python -m http.server 8088
pause
