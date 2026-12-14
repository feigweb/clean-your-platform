#!/usr/bin/env bash
# 打包 Chrome 分发包：dist/clean-your-platform-<version>.zip
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION="$(node -p "require('${ROOT}/extension/manifest.json').version")"
OUT="${ROOT}/dist"
NAME="clean-your-platform-${VERSION}"

mkdir -p "$OUT"
rm -f "${OUT}/${NAME}.zip"

cd "${ROOT}/extension"
zip -qr "${OUT}/${NAME}.zip" . \
  -x '*.DS_Store' \
  -x '__MACOSX/*' \
  -x '*.map'

echo "wrote ${OUT}/${NAME}.zip"
unzip -l "${OUT}/${NAME}.zip" | tail -3
