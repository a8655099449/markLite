#!/usr/bin/env bash
# MarkLite macOS 一键安装与自动放行脚本（免手动拖拽、自动处理未公证拦截）
set -euo pipefail

REPO="${MARKLITE_REPO:-a8655099449/markLite}"
ARCH="$(uname -m)"
if [ "$ARCH" = "arm64" ]; then
  PATTERN="aarch64"
else
  PATTERN="x64"
fi

echo "==> 正在查询 MarkLite 最新版本 ($REPO)..."
API_URL="https://api.github.com/repos/${REPO}/releases/latest"
RELEASE_JSON="$(curl -fsSL "$API_URL")"

DMG_URL="$(printf '%s' "$RELEASE_JSON" | grep -Eo "https://[^\"]+${PATTERN}[^\"]*\\.dmg" | head -n 1 || true)"
if [ -z "$DMG_URL" ]; then
  # Apple Silicon 机器下如无对应架构包，尝试兼容包或另一架构
  DMG_URL="$(printf '%s' "$RELEASE_JSON" | grep -Eo 'https://[^"]+\.dmg' | head -n 1 || true)"
fi

if [ -z "$DMG_URL" ]; then
  echo "错误：未在 GitHub Releases 中找到可用的 macOS .dmg 安装包。"
  exit 1
fi

TMP_DIR="$(mktemp -d /tmp/marklite-install.XXXXXX)"
DMG_PATH="${TMP_DIR}/MarkLite.dmg"
MOUNT_DIR="${TMP_DIR}/mnt"
mkdir -p "$MOUNT_DIR"

cleanup() {
  hdiutil detach "$MOUNT_DIR" -quiet >/dev/null 2>&1 || hdiutil detach "$MOUNT_DIR" -force >/dev/null 2>&1 || true
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

echo "==> 正在清理已挂载的旧版 MarkLite 镜像..."
for vol in /Volumes/MarkLite*; do
  if [ -d "$vol" ]; then
    hdiutil detach "$vol" -quiet >/dev/null 2>&1 || hdiutil detach "$vol" -force >/dev/null 2>&1 || true
  fi
done

echo "==> 正在下载安装包：$DMG_URL"
curl -fL --progress-bar "$DMG_URL" -o "$DMG_PATH"

echo "==> 正在挂载并安装到 /Applications/MarkLite.app..."
hdiutil attach "$DMG_PATH" -mountpoint "$MOUNT_DIR" -nobrowse -noautoopen -quiet

APP_SRC="$(find "$MOUNT_DIR" -maxdepth 2 -name '*.app' -print -quit)"
if [ -z "$APP_SRC" ]; then
  echo "错误：DMG 镜像中未找到 .app 应用包。"
  exit 1
fi

DEST_APP="/Applications/MarkLite.app"
if [ -d "$DEST_APP" ]; then
  rm -rf "$DEST_APP"
fi

ditto "$APP_SRC" "$DEST_APP"
xattr -cr "$DEST_APP" >/dev/null 2>&1 || true

echo "==> 安装完成，正在启动 MarkLite..."
open -a "$DEST_APP"
