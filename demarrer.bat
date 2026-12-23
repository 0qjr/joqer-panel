@echo off
chcp 65001 >nul
title Joqer - Panel
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js 22 ou plus est nécessaire : https://nodejs.org & pause & exit /b 1)
node --disable-warning=ExperimentalWarning outils\installer.js
if %errorlevel%==2 goto compte
if errorlevel 1 (pause & exit /b 1)
goto lancer
:compte
set "ADRESSE="
set /p "ADRESSE=Votre adresse e-mail : "
if not defined ADRESSE goto compte
node --disable-warning=ExperimentalWarning outils\installer.js "%ADRESSE%"
if %errorlevel%==2 goto compte
if errorlevel 1 (pause & exit /b 1)
:lancer
node --disable-warning=ExperimentalWarning outils\lancer.js
pause
