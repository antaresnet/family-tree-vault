@echo off
rem Doble clic: arranca el arbol y lo abre en el navegador. Cierra esta ventana para apagarlo.
cd /d "%~dp0"
start "" /min cmd /c "timeout /t 1 /nobreak >nul & start http://localhost:4321"
node server.mjs
pause
