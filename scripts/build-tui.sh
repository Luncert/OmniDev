#!/usr/bin/env bash
# Build omnidev + omnidev-tui for the current platform only.
# For cross-platform builds, use GitHub Actions (.github/workflows/build-tui.yml).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"

# Detect platform
OS="$(uname -s | tr '[:upper:]' '[:lower:]')"
ARCH="$(uname -m)"
[[ "$ARCH" == "x86_64" ]] && ARCH="x64"
[[ "$ARCH" == "aarch64" ]] && ARCH="arm64"
PLATFORM="$OS-$ARCH"

OUTDIR="$ROOT/dist/$PLATFORM"
mkdir -p "$OUTDIR"

echo "==> Building for $PLATFORM..."

echo "  omnidev-tui (Bun)..."
cd "$ROOT/tui-app"
~/.bun/bin/bun run build.ts

echo "  omnidev (Go)..."
cd "$ROOT/go-cli"
go build -o "$OUTDIR/omnidev" .

echo ""
echo "Done: $OUTDIR/"
ls -lh "$OUTDIR"
