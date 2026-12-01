#!/usr/bin/env bash
# Linux / macOS 入口。逻辑全在 run.py 里，这里只挑解释器。
set -euo pipefail
cd "$(dirname "$0")"

if [ -x ".venv/bin/python" ]; then
  exec .venv/bin/python run.py "$@"
fi

for candidate in python3.13 python3.12 python3.11 python3; do
  if command -v "$candidate" >/dev/null 2>&1; then
    exec "$candidate" run.py "$@"
  fi
done

echo "找不到 Python 3.11+。装一个再跑。" >&2
exit 1
