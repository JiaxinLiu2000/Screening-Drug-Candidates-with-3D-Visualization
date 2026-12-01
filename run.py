#!/usr/bin/env python3
"""Start the whole application with one command.

    python run.py            # set up whatever is missing, then serve
    python run.py --check     # say what is missing, change nothing
    python run.py --dev       # vite dev server instead of a production build
    python run.py --no-browser

This runs **before** the virtual environment exists, so it imports nothing
outside the standard library and must work on any Python 3.11+.

What it does, in order, skipping each step that is already done:

 1. create `.venv` and install `requirements.txt` with `--no-deps`
 2. fetch the 236 MB affinity model (a release asset, not in the repository)
 3. `npm install`, then build the interface
 4. start the API on `API_PORT` and wait until it reports `ready`
 5. serve the interface on `WEB_PORT` and open a browser

**Both port numbers are fixed, and the script refuses to move them.** The API
allows exactly two browser origins, both on `WEB_PORT`, and the interface is
built with `127.0.0.1:API_PORT` compiled in as its API base. A
process that came up on some other port would look like it had started and then
fail every request with a CORS error, which is a worse outcome than refusing to
start: so if a port is taken, this says which one and stops.

Ctrl+C stops both processes.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import socket
import subprocess
import sys
import time
import unicodedata
import urllib.error
import urllib.request
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
VENV = ROOT / ".venv"
FRONTEND = ROOT / "app" / "frontend"

#: Deliberately obscure, and adjacent so they are easy to remember together.
#: The usual dev ports (3000, 5000, 8080, 8888, and Vite's and uvicorn's own
#: defaults) collide with whatever else a machine happens to be running; these
#: do not, and they sit below the ephemeral range and outside the ranges
#: Windows reserves for Hyper-V (checked with
#: `netsh int ipv4 show excludedportrange protocol=tcp`).
API_PORT = 18731
WEB_PORT = 18732
HEALTH = f"http://127.0.0.1:{API_PORT}/api/health"

#: The model the interface serves. Everything else is committed.
AFFINITY_MODEL = "affinity_extra_trees_cold"


# --------------------------------------------------------------- 输出

def say(step: str, detail: str = "") -> None:
    print(f"[run] {step}{(' — ' + detail) if detail else ''}", flush=True)


def display_width(text: str) -> int:
    """How many terminal columns `text` takes up.

    `len()` is wrong for the labels here: a CJK character is one character and
    two columns wide, so padding by length staggers the column.
    """
    return sum(2 if unicodedata.east_asian_width(ch) in ("W", "F") else 1
               for ch in text)


def die(problem: str, fix: str = "") -> None:
    print(f"\n[run] 停下了：{problem}", file=sys.stderr)
    if fix:
        print(f"[run] 怎么办：{fix}", file=sys.stderr)
    sys.exit(1)


# --------------------------------------------------------------- 环境

def venv_python() -> Path:
    """The interpreter inside `.venv`, whether or not it exists yet."""
    if os.name == "nt":
        return VENV / "Scripts" / "python.exe"
    return VENV / "bin" / "python"


def venv_ready() -> bool:
    """Does `.venv` exist and import what the service needs?

    Importing is the check, not the presence of the directory: a half-finished
    install leaves a venv behind, and the failure then surfaces fifteen seconds
    later as a traceback from uvicorn instead of here.
    """
    python = venv_python()
    if not python.exists():
        return False
    probe = subprocess.run(
        [str(python), "-c", "import fastapi, uvicorn, rdkit, torch, sklearn"],
        capture_output=True,
    )
    return probe.returncode == 0


def ensure_venv() -> None:
    if venv_ready():
        say("依赖已就位", str(venv_python().relative_to(ROOT)))
        return
    if not venv_python().exists():
        say("建虚拟环境", ".venv")
        run([sys.executable, "-m", "venv", str(VENV)], "创建 .venv 失败")
    # `--no-deps` is required, not a speed-up: requirements.txt is a complete
    # lock, and letting the resolver run installs both `rdkit` and `rdkit-pypi`
    # into the same package directory. See README §Setup.
    say("装依赖", "requirements.txt（--no-deps，几分钟）")
    run([str(venv_python()), "-m", "pip", "install", "--no-deps",
         "-r", str(ROOT / "requirements.txt")],
        "装依赖失败",
        fix="看上面 pip 的报错；网络不通时先配好 pip 源再重跑。")


# --------------------------------------------------------------- 模型

def model_state() -> tuple[bool, str]:
    """Is the served model present and the file the registry describes?

    Size is checked as well as presence because a truncated download is a
    pickle that joblib will usually load anyway, giving a model that scores
    differently from the one the report describes.
    """
    registry = json.loads((ROOT / "models" / "registry.json").read_text("utf-8"))
    entry = registry["models"][AFFINITY_MODEL]
    path = ROOT / "models" / entry["file"]
    if not path.exists():
        return False, f"{entry['file']} 不在（{entry['bytes'] / 1e6:.0f} MB，发布附件）"
    actual = path.stat().st_size
    if actual != entry["bytes"]:
        return False, (f"{entry['file']} 大小不对："
                       f"{actual} ≠ {entry['bytes']}，像是下载被截断")
    return True, f"{entry['file']}（{actual / 1e6:.0f} MB）"


def ensure_model() -> None:
    ok, detail = model_state()
    if ok:
        say("模型已就位", detail)
        return
    say("取模型", detail)
    # The fetch script verifies length and sha256 before moving the file into
    # place, so this does not need to re-check.
    run([str(venv_python()), str(ROOT / "src" / "47_fetch_affinity_model.py"),
         "--force"],
        "取模型失败",
        fix=("手动下载：见 src/47_fetch_affinity_model.py 里的发布地址；"
             "或者用 src/45_export_affinity_cold.py 自己重训（需要 data/processed/）。"))


# --------------------------------------------------------------- 前端

def npm() -> str:
    found = shutil.which("npm")
    if not found:
        die("找不到 npm。界面是 React 写的，要 Node 才能构建。",
            "装 Node 18+（https://nodejs.org），重开终端再跑。")
    return found


def ensure_frontend(dev: bool) -> None:
    if not (FRONTEND / "node_modules").exists():
        say("装前端依赖", "npm install")
        run([npm(), "install"], "npm install 失败", cwd=FRONTEND)
    else:
        say("前端依赖已就位", "node_modules")
    if dev:
        return
    # Build every time rather than only when `dist/` is missing: `dist/` is a
    # snapshot of whatever the source said last time it ran, and shipping a
    # stale interface against fresh code is exactly the kind of mismatch this
    # script exists to avoid. It takes a couple of seconds.
    say("构建界面", "npm run build")
    run([npm(), "run", "build"], "构建失败", cwd=FRONTEND)


# --------------------------------------------------------------- 端口

def port_free(port: int) -> bool:
    with socket.socket() as probe:
        probe.settimeout(0.4)
        return probe.connect_ex(("127.0.0.1", port)) != 0


def require_ports() -> None:
    for port, what in ((API_PORT, "打分服务"), (WEB_PORT, "界面")):
        if not port_free(port):
            die(f"{port} 端口已被占用，而{what}只能用这个端口。",
                f"先停掉占着 {port} 的进程"
                + (f"（Windows: netstat -ano | findstr :{port}）"
                   if os.name == "nt" else "（lsof -i :%d）" % port)
                + f"。换端口不行：接口只放行 {WEB_PORT} 这一个来源，"
                  f"界面里编译进去的服务地址也是 {API_PORT}。")


# --------------------------------------------------------------- 跑

def run(cmd: list[str], problem: str, *, cwd: Path | None = None,
        fix: str = "") -> None:
    result = subprocess.run(cmd, cwd=cwd)
    if result.returncode != 0:
        die(f"{problem}（退出码 {result.returncode}）", fix)


def wait_for_api(process: subprocess.Popen, timeout: float = 180.0) -> None:
    """Block until the API reports `ready`, or say why it never did.

    The first request loads a 236 MB forest and the protein embeddings, which
    takes about fifteen seconds; `/api/health` answers immediately throughout
    and reports `loading` until the warm-up finishes, so this polls it rather
    than guessing a sleep.
    """
    deadline = time.time() + timeout
    started = time.time()
    last = ""
    while time.time() < deadline:
        if process.poll() is not None:
            die(f"打分服务自己退了（退出码 {process.returncode}）",
                "看上面 uvicorn 的报错。")
        try:
            with urllib.request.urlopen(HEALTH, timeout=3) as response:
                health = json.loads(response.read())
            state = health.get("state", "?")
            if health.get("ok"):
                say("打分服务就绪",
                    f"{health.get('models_loaded', '?')} 个模型，"
                    f"{health.get('targets', '?')} 个蛋白")
                return
            if state == "failed":
                die("模型没能装入：" + str(health.get("error")),
                    "跑 python src/38_export_models.py 重新导出模型。")
            if state != last:
                say("等打分服务预热", "首次约 15 秒")
                last = state
        except (urllib.error.URLError, OSError, json.JSONDecodeError):
            pass
        # Fast at first so a warm start is not made to wait, then slow down.
        # uvicorn logs every one of these, and at 0.5 s a cold start buried the
        # startup messages under a hundred lines of "GET /api/health 200 OK".
        time.sleep(0.25 if time.time() - started < 3 else 2.0)
    die("打分服务 3 分钟都没就绪", "看上面 uvicorn 的输出。")


def main() -> int:
    parser = argparse.ArgumentParser(description="一键启动筛选应用")
    parser.add_argument("--check", action="store_true",
                        help="只报告缺什么，不动任何东西")
    parser.add_argument("--dev", action="store_true",
                        help="用 vite 开发服务器，不做生产构建")
    parser.add_argument("--no-browser", action="store_true",
                        help="不自动开浏览器")
    args = parser.parse_args()

    if args.check:
        print("[run] 检查（什么都不改）\n")
        # Two different kinds of "not ready", and they must not be reported the
        # same way. A missing prerequisite is something `python run.py` installs
        # for you; a busy port is something only you can clear, and telling
        # someone it will be "装上" is simply wrong. They are counted
        # separately for the same reason.
        missing = [
            ("Python 依赖", venv_ready(), str(venv_python().relative_to(ROOT))),
            ("服务用的模型", *model_state()),
            ("前端依赖", (FRONTEND / "node_modules").exists(), "node_modules"),
            ("npm", shutil.which("npm") is not None,
             shutil.which("npm") or "没找到，要装 Node"),
        ]
        ports = [
            (f"{API_PORT} 端口", port_free(API_PORT), "打分服务"),
            (f"{WEB_PORT} 端口", port_free(WEB_PORT), "界面"),
        ]
        rows = missing + ports
        # Pad by display width, not by character count: the labels are Chinese
        # and a CJK character occupies two terminal columns, so `f"{name:<14}"`
        # puts every row's detail at a different place.
        width = max(display_width(name) for name, _, _ in rows)
        for name, ok, detail in missing:
            pad = " " * (width - display_width(name))
            print(f"  {'就绪' if ok else '缺  '}  {name}{pad}  {detail}")
        for name, free, detail in ports:
            pad = " " * (width - display_width(name))
            print(f"  {'空着' if free else '占用'}  {name}{pad}  {detail}")

        absent = [name for name, ok, _ in missing if not ok]
        busy = [name for name, free, _ in ports if not free]
        print()
        if absent:
            print(f"[run] 缺 {len(absent)} 项：{'、'.join(absent)}。"
                  " `python run.py` 会装上。")
        if busy:
            print(f"[run] {'、'.join(busy)}被占用。这个得你自己停掉占用的进程 ——"
                  " 端口是写死的，换不了。")
        if not absent and not busy:
            print("[run] 都齐了，`python run.py` 可以直接起。")
        return 1 if (absent or busy) else 0

    say("开始", f"{ROOT}")
    require_ports()
    ensure_venv()
    ensure_model()
    ensure_frontend(args.dev)

    api = subprocess.Popen(
        [str(venv_python()), "-m", "uvicorn", "app.backend.main:app",
         "--host", "127.0.0.1", "--port", str(API_PORT)],
        cwd=ROOT,
    )
    web: subprocess.Popen | None = None
    try:
        wait_for_api(api)
        web_cmd = [npm(), "run", "dev" if args.dev else "preview"]
        say("起界面", " ".join(web_cmd[1:]) + f" → :{WEB_PORT}")
        web = subprocess.Popen(web_cmd, cwd=FRONTEND)

        url = f"http://localhost:{WEB_PORT}/"
        for _ in range(60):
            if not port_free(WEB_PORT):
                break
            if web.poll() is not None:
                die(f"界面没起来（退出码 {web.returncode}）", "看上面 vite 的报错。")
            time.sleep(0.5)

        print()
        say("好了", url)
        print(f"\n    界面   {url}\n    接口   http://127.0.0.1:{API_PORT}/docs\n"
              f"\n    Ctrl+C 停止\n", flush=True)
        if not args.no_browser:
            webbrowser.open(url)

        while True:
            if api.poll() is not None:
                die(f"打分服务退了（退出码 {api.returncode}）")
            if web.poll() is not None:
                die(f"界面退了（退出码 {web.returncode}）")
            time.sleep(1)
    except KeyboardInterrupt:
        print()
        say("收到 Ctrl+C，停止")
        return 0
    finally:
        for process in (web, api):
            if process is None or process.poll() is not None:
                continue
            # Ask first, then insist: uvicorn closes its sockets on the polite
            # signal, and a killed process can leave the port in TIME_WAIT long
            # enough that the next `python run.py` refuses to start.
            process.terminate()
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                process.kill()


if __name__ == "__main__":
    sys.exit(main())
