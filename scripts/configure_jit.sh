#!/usr/bin/env bash
# Toggle compile-time JIT inclusion for standalone single-file `kovar run` / `kovar build <file>` builds.
# Project builds (`kovar build . -Djit=false`) automatically strip JIT via `build.kova` + `build_cfg`.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CFG_FILE="$ROOT_DIR/x/script/jit_cfg/jit_cfg.kova"

usage() {
  echo "Usage: $0 <on|off|status>" >&2
  exit 2
}

if [[ $# -ne 1 ]]; then
  usage
fi

case "$1" in
  on|true|1)
    sed -i.bak 's/pub const COMPILE_ENABLE_JIT: bool = .*/pub const COMPILE_ENABLE_JIT: bool = true/' "$CFG_FILE"
    rm -f "$CFG_FILE.bak"
    echo "compile-time JIT: enabled (COMPILE_ENABLE_JIT = true)"
    ;;
  off|false|0)
    sed -i.bak 's/pub const COMPILE_ENABLE_JIT: bool = .*/pub const COMPILE_ENABLE_JIT: bool = false/' "$CFG_FILE"
    rm -f "$CFG_FILE.bak"
    echo "compile-time JIT: disabled (COMPILE_ENABLE_JIT = false)"
    ;;
  status)
    grep 'pub const COMPILE_ENABLE_JIT' "$CFG_FILE"
    ;;
  *)
    usage
    ;;
esac
