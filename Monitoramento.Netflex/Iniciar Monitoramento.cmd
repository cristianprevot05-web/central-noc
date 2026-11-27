@echo off
rem Abre o Monitoramento Netflex pela API local (guarda os tokens do Zabbix e do IXC fora do navegador).
cd /d "%~dp0"
where node >nul 2>nul || (echo Instale o Node.js em https://nodejs.org e rode de novo. & pause & exit /b 1)
start "" http://localhost:8080
node api\servidor.mjs
pause
