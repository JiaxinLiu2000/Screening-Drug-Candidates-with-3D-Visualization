@echo off
REM 双击就能跑。真正的逻辑全在 run.py 里 —— 这个文件只负责找到一个 Python
REM 并把参数原样递过去，所以 Windows 和其它系统跑的是同一段代码。
REM
REM 优先用 .venv 里的解释器：它已经装好依赖了，省掉 run.py 再探一次。
setlocal
cd /d "%~dp0"

if exist ".venv\Scripts\python.exe" (
  ".venv\Scripts\python.exe" run.py %*
  goto :done
)

where py >nul 2>nul && (
  py -3 run.py %*
  goto :done
)

where python >nul 2>nul && (
  python run.py %*
  goto :done
)

echo.
echo 找不到 Python。装 Python 3.11 以上，勾选 "Add to PATH"，再双击这个文件。
echo https://www.python.org/downloads/
echo.

:done
REM 双击进来的窗口会在这里停住，否则报错信息一闪就没了。
if "%~1"=="" pause
endlocal
