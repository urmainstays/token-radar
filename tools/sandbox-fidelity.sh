#!/bin/sh
# Sandbox-fidelity run without Docker: replicates the grader's shape —
# read-only /bot, read-only /input, empty writable /output, nobody user,
# cwd /, TZ=UTC, pinned env — twice, then diffs the two outputs byte for byte.
set -eu
ROOT=$(cd "$(dirname "$0")/.." && pwd)
SBX=$(mktemp -d /tmp/radar-sbx.XXXXXX)
chmod 0755 "$SBX"
trap 'chmod -R u+w "$SBX" 2>/dev/null; rm -rf "$SBX"' EXIT
mkdir -p "$SBX/bot" "$SBX/input" "$SBX/out1" "$SBX/out2"
cp -r "$ROOT/main.ts" "$ROOT/lib" "$ROOT/dashboard" "$ROOT/screenshots" "$ROOT/vendor" "$SBX/bot/"
cp "${SNAPSHOT_PATH:-$ROOT/../token-radar-kit/token-radar-01-kit/input/snapshot.json}" "$SBX/input/snapshot.json"
chmod -R a-w "$SBX/bot" "$SBX/input"
find "$SBX/bot" "$SBX/input" -type d -exec chmod 0555 {} +
find "$SBX/bot" "$SBX/input" -type f -exec chmod 0444 {} +
chmod 0777 "$SBX/out1" "$SBX/out2"
NODE=$(command -v node)
for OUT in out1 out2; do
  runuser -u nobody -- env -i TZ=UTC LANG=C.UTF-8 PYTHONHASHSEED=0 \
    MAKEFUN_BOT_DIR="$SBX/bot" MAKEFUN_INPUT_DIR="$SBX/input" MAKEFUN_OUTPUT_DIR="$SBX/$OUT" \
    timeout 120 "$NODE" "$SBX/bot/main.ts" > "$SBX/$OUT.log" 2>&1 || { echo "RUN $OUT FAILED"; cat "$SBX/$OUT.log"; exit 1; }
  echo "run $OUT ok: $(head -1 "$SBX/$OUT.log")"
done
if diff -r "$SBX/out1" "$SBX/out2" > /dev/null; then echo "DETERMINISM: two sandbox runs byte-identical"; else echo "DETERMINISM FAILED"; diff -r "$SBX/out1" "$SBX/out2" | head; exit 1; fi
BAD=$(find "$SBX/out1" -type f ! -perm 644 | head -3)
DIRBAD=$(find "$SBX/out1" -type d ! -perm 755 | head -3)
echo "file modes ok: ${BAD:-yes} / dir modes ok: ${DIRBAD:-yes}"
ls -la "$SBX/out1" | head -8
