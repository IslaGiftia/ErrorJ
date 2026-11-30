@echo off
chcp 65001 >nul 2>nul
title Standards Knowledge Base
cd /d "%~dp0"

rem ---- locate Node.js -------------------------------------------------------
set "NODE_EXE="
where node >nul 2>nul && set "NODE_EXE=node"
if not defined NODE_EXE if exist "%~dp0node.exe" set "NODE_EXE=%~dp0node.exe"
if not defined NODE_EXE if exist "%ProgramFiles%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles%\nodejs\node.exe"
if not defined NODE_EXE if exist "%ProgramFiles(x86)%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles(x86)%\nodejs\node.exe"
if not defined NODE_EXE if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "NODE_EXE=%LOCALAPPDATA%\Programs\nodejs\node.exe"
if not defined NODE_EXE if exist "%USERPROFILE%\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe" set "NODE_EXE=%USERPROFILE%\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"

if not defined NODE_EXE goto nonode

"%NODE_EXE%" "scripts\start.mjs"
if errorlevel 1 pause
exit /b 0

:nonode
echo.
echo   [x] Node.js not found on this computer.
echo.
echo       Please install Node.js LTS first:
echo         https://nodejs.org/zh-cn
echo.
echo       (Portable option: put node.exe next to this file.)
echo.
echo       After installing, double-click this file again.
echo.
start "" "https://nodejs.org/zh-cn"
pause
exit /b 1
