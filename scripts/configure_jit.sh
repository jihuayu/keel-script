#!/usr/bin/env bash
# Toggle compile-time JIT inclusion for standalone single-file `kovar run` / `kovar build <file>` builds.
# Project builds (`kovar build . -Djit=false`) override `build_cfg` directly via the build option registry.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CFG_FILE="$ROOT_DIR/x/script/jit_cfg/jit_cfg.kova"
FALLBACK_BUILD_CFG="$ROOT_DIR/x/script/jit_cfg/build_cfg.kova"

clear_cached_build_cfg() {
  rm -f "$ROOT_DIR/.keel-cache/build_cfg.keel" "$ROOT_DIR/.kovar-cache/build_cfg.keel"
  if [[ -n "${KOVAR_LOCAL_CACHE_DIR:-}" ]]; then
    rm -f "$KOVAR_LOCAL_CACHE_DIR/build_cfg.keel"
  fi
  if [[ -n "${KEEL_LOCAL_CACHE_DIR:-}" ]]; then
    rm -f "$KEEL_LOCAL_CACHE_DIR/build_cfg.keel"
  fi
}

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
    sed -i.bak 's/return .*/return true/' "$FALLBACK_BUILD_CFG"
    rm -f "$CFG_FILE.bak" "$FALLBACK_BUILD_CFG.bak"
    clear_cached_build_cfg
    echo "compile-time JIT: enabled (COMPILE_ENABLE_JIT = true)"
    ;;
  off|false|0)
    sed -i.bak 's/pub const COMPILE_ENABLE_JIT: bool = .*/pub const COMPILE_ENABLE_JIT: bool = false/' "$CFG_FILE"
    sed -i.bak 's/return .*/return false/' "$FALLBACK_BUILD_CFG"
    rm -f "$CFG_FILE.bak" "$FALLBACK_BUILD_CFG.bak"
    clear_cached_build_cfg
    echo "compile-time JIT: disabled (COMPILE_ENABLE_JIT = false)"
    ;;
  status)
    grep 'pub const COMPILE_ENABLE_JIT' "$CFG_FILE"
    ;;
  *)
    usage
    ;;
esac
