#!/usr/bin/env bash
# 新人一键初始化。负责全部环境准备，让「clone → bootstrap → 填 .env → 冒烟变绿」四步成立。
set -euo pipefail
cd "$(dirname "$0")"

echo "==> 检查 Node 版本（需 >= 20；见 .nvmrc）"
node -v

echo "==> 安装依赖"
if [ -f package-lock.json ]; then npm ci; else npm install; fi

# 若接入 Playwright，取消下一行注释：
# npx playwright install

echo "==> 检查 .env"
if [ ! -f .env ]; then
  cp .env.example .env
  echo "    已从 .env.example 生成 .env —— 请填入你自己的测试账号（值不入库；账号按人隔离）。"
fi
# 提示缺失项（只看变量名，不看值）
missing=$(grep -E '^[A-Z].*=$' .env || true)
if [ -n "$missing" ]; then
  echo "    ⚠ 以下变量还没填值："
  echo "$missing" | sed 's/=$//; s/^/       - /'
fi

echo "==> 冒烟：runner status"
node runner/index.js status || true

echo ""
echo "完成。前置条件（仓库解决不了、写在这里）："
echo "  - 内网系统需先连 VPN"
echo "  - 会改服务端状态的操作（如重置）多人共用账号会互踩 → 每人用自己的 .env"
echo ""
echo "下一步：把原子放进 inbox/，跑 'npm run gate' 入库；'npm run replay' 保鲜。"
