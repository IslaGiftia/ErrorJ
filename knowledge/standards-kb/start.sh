#!/usr/bin/env bash
# 标准知识库 · macOS / Linux 启动脚本
set -u
cd "$(dirname "$0")" || exit 1

find_node() {
  if command -v node >/dev/null 2>&1; then echo "node"; return; fi
  for p in "./node" "/usr/local/bin/node" "/opt/homebrew/bin/node" "/usr/bin/node"; do
    if [ -x "$p" ]; then echo "$p"; return; fi
  done
}

NODE_BIN="$(find_node)"

if [ -z "${NODE_BIN}" ]; then
  echo ""
  echo "  ✖ 未检测到 Node.js"
  echo "    请先安装 Node.js LTS：https://nodejs.org/zh-cn"
  echo "    （也可以把 node 可执行文件放到本目录下）"
  echo "    安装完成后重新运行本脚本。"
  echo ""
  read -r -p "  按回车键退出…" _
  exit 1
fi

"${NODE_BIN}" "scripts/start.mjs"
status=$?
if [ "$status" -ne 0 ]; then
  read -r -p "  按回车键退出…" _
fi
exit "$status"
