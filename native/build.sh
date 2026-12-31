#!/bin/sh
# Run from the repository root on Linux or macOS. Pass --bench for the Node benchmark binding.
set -eu
if [ "${1:-}" = --bench ]; then
  node native/check-blood.mjs --compiler-only
else
  node native/check-blood.mjs --compiler
fi
mkdir -p out
case "$(uname -s)" in
  Darwin) extension=dylib; rpath='@loader_path'; addon_flags='-bundle -undefined dynamic_lookup' ;;
  *) extension=so; rpath='$ORIGIN'; addon_flags='-shared -fPIC' ;;
esac
blood build thumb --emit cdylib --opt 3 -o "out/libmicrograph.$extension"
if [ "${1:-}" = --bench ]; then
  headers=$(node -p 'require("node:path").resolve(process.execPath, "../../include/node")')
  cc -std=c11 -O2 -Wall -Wextra $addon_flags ${BENCH_FLAGS:-} -I"$headers" native/bench.c -Lout -lmicrograph "-Wl,-rpath,$rpath" -o out/micrograph-bench.node
else
  blood build thumbnailer.main --opt 3 -o out/micrograph
fi
