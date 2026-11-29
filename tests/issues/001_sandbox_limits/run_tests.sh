#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd -P)"
tool="${KEEL_BIN:-/Users/jihuayu/code/keel/build/keelc}"
work="$(mktemp -d "${TMPDIR:-/tmp}/kscript-001.XXXXXXXX")"
trap 'rm -rf -- "$work"' EXIT

python3 "$root/tests/dwu/127/prepare_runtime.py" "$root" "$work"
mkdir -p "$work/tests"
cp "$root/tests/issues/001_sandbox_limits/sandbox_test.kova" "$work/tests/sandbox_test.keel"
cat > "$work/keel.mod" <<'MOD'
{
    name: "sandbox_limits",
    version: "0.1.0",
    keel: "0.2.0",
    paths: ["x", "tests", "keel.mod"],
    capabilities: [],
}
MOD

cd "$work"
echo "==> Checking the sandbox-limit acceptance entry point"
"$tool" check tests/sandbox_test.keel
echo "==> Running sandbox-limit acceptance"
"$tool" run tests/sandbox_test.keel
echo "==> Running sandbox-limit acceptance (--sanitize=mem)"
"$tool" run --sanitize=mem tests/sandbox_test.keel
