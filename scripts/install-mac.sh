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

echo "==> 正在查询 MarkLite 最新可用 macOS 版本 ($REPO)..."
API_URL="https://api.github.com/repos/${REPO}/releases/latest"
RELEASE_JSON="$(curl -fsSL "$API_URL" 2>/dev/null || true)"

pick_dmg_url() {
  local json="$1"
  local url
  url="$(printf '%s' "$json" | grep -Eo "https://[^\"]+${PATTERN}[^\"]*\\.dmg" | head -n 1 || true)"
  if [ -z "$url" ]; then
    # Apple Silicon 机器下如无对应架构包，尝试兼容包或另一架构
    url="$(printf '%s' "$json" | grep -Eo 'https://[^"]+\.dmg' | head -n 1 || true)"
  fi
  printf '%s' "$url"
}

DMG_URL="$(pick_dmg_url "$RELEASE_JSON")"

# 若最新 Release 仅包含 Windows 安装包（双端解耦发布场景），自动回溯最近 10 个正式 Release 获取最新 macOS DMG
if [ -z "$DMG_URL" ]; then
  echo "==> 最新版本暂未包含 macOS 安装包，正在自动检索最近的 macOS 正式版本..."
  RELEASES_LIST="$(curl -fsSL "https://api.github.com/repos/${REPO}/releases?per_page=10" 2>/dev/null || true)"
  if command -v python3 >/dev/null 2>&1 && [ -n "$RELEASES_LIST" ]; then
    DMG_URL="$(printf '%s' "$RELEASES_LIST" | python3 - "$PATTERN" <<'PY'
import json, sys
pattern = sys.argv[1].lower()
try:
    releases = json.load(sys.stdin)
except Exception:
    sys.exit(0)
if not isinstance(releases, list):
    sys.exit(0)
for rel in releases:
    if not isinstance(rel, dict) or rel.get("draft") or rel.get("prerelease"):
        continue
    assets = rel.get("assets") or []
    dmgs = [
        a.get("browser_download_url", "")
        for a in assets
        if isinstance(a, dict)
        and str(a.get("name", "")).lower().endswith(".dmg")
        and str(a.get("browser_download_url", "")).startswith("https://")
    ]
    preferred = [u for u in dmgs if pattern in u.lower()]
    if preferred:
        print(preferred[0])
        sys.exit(0)
    if dmgs:
        print(dmgs[0])
        sys.exit(0)
PY
)"
  fi
  if [ -z "$DMG_URL" ]; then
    DMG_URL="$(pick_dmg_url "$RELEASES_LIST")"
  fi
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
