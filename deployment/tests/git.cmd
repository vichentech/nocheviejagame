@echo off
rem Test-only wrapper: a temporary Git tree stands in for a commit; no branch or commit is created.
if "%~1"=="-C" if "%~3"=="rev-parse" if "%~4"=="--verify" (
  echo %NOCHEVIEJA_TEST_TREE%
  exit /b 0
)
"%NOCHEVIEJA_REAL_GIT%" %*
