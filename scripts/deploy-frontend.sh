#!/usr/bin/env bash
# 安全部署前端静态包到 Nginx 目录：通过临时 worktree 从 origin/main 构建，
# 不修改工作目录中的 server/ 或运行中的后端进程。
set -euo pipefail

REPO_DIR="${REPO_DIR:-/home/ubuntu/shuyoufang}"
TARGET_DIR="${TARGET_DIR:-/var/www/shuyoufang}"
BRANCH="${BRANCH:-origin/main}"
WORKTREE_DIR="/tmp/shuyoufang-web-build"
BACKUP_DIR="/tmp/shuyoufang-www-backup-$(date +%Y%m%d-%H%M%S)"

cleanup() {
  git -C "$REPO_DIR" worktree remove -f "$WORKTREE_DIR" >/dev/null 2>&1 || true
  rm -rf "$WORKTREE_DIR"
}
trap cleanup EXIT

echo "[1/4] 拉取最新远端代码 ($BRANCH)..."
git -C "$REPO_DIR" fetch origin main

echo "[2/4] 创建临时构建目录并构建前端..."
cleanup
git -C "$REPO_DIR" worktree add --detach "$WORKTREE_DIR" "$BRANCH"
npm --prefix "$WORKTREE_DIR/client" ci
npm --prefix "$WORKTREE_DIR/client" run build

echo "[3/4] 备份现有静态站点到 $BACKUP_DIR..."
sudo cp -a "$TARGET_DIR" "$BACKUP_DIR"

echo "[4/4] 同步新构建产物到 $TARGET_DIR..."
sudo rsync -a --delete "$WORKTREE_DIR/client/dist/" "$TARGET_DIR/"
sudo chmod -R a+rX "$TARGET_DIR"

echo "部署完成！当前版本：$(git -C "$REPO_DIR" rev-parse --short "$BRANCH")"
